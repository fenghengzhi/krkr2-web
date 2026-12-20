// Shared production implementation, included inside namespace TJS. The native
// sanitizer harness compiles this exact code with instrumented value/allocator
// boundaries; real TJS finalizers are covered by the hosted WASM regressions.
#define TJS_VA_ONE_ALLOC_MAX 1024
static std::atomic<std::uint64_t> TJSCompactVariantArrayMagic{0};
static std::mutex TJSVariantArrayStackMutex;
static std::set<tTJSVariantArrayStack*> TJSVariantArrayStacks;

tTJSVariantArrayStack::tTJSVariantArrayStack(bool retainFrames) : RetainFrames(retainFrames) {
    NumArraysAllocated = NumArraysUsing = 0;
    Arrays = nullptr;
    Current = nullptr;
    OperationDisabledCount = 0;
    CompactVariantArrayMagic = TJSCompactVariantArrayMagic.load(std::memory_order_relaxed);
    std::lock_guard<std::mutex> registry(TJSVariantArrayStackMutex);
    TJSVariantArrayStacks.insert(this);
}

tTJSVariantArrayStack::~tTJSVariantArrayStack() {
    // Remove the lifetime from the registry before deleting any values. Never
    // take registry after MetadataMutex; the global compactor uses that order.
    {
        std::lock_guard<std::mutex> registry(TJSVariantArrayStackMutex);
        TJSVariantArrayStacks.erase(this);
    }
    OperationDisabledCount++;
    for(tjs_int i = 0; i < NumArraysAllocated; i++) delete[] Arrays[i].Array;
    TJS_free(Arrays);
    Arrays = nullptr;
}

void tTJSVariantArrayStack::IncreaseVariantArray(tjs_int num) {
    if(NumArraysUsing == NumArraysAllocated) {
        // Publish only after both allocations succeed. A descriptor-table move
        // does not move any register block or its live frame pointers.
        auto values = std::make_unique<tTJSVariant[]>(num);
        auto* next = static_cast<tVariantArray*>(TJS_realloc(
            Arrays, sizeof(tVariantArray) * (NumArraysUsing + 1)));
        if(!next) TJS_eTJSError(TJSInsufficientMem);
        Arrays = next;
        Arrays[NumArraysUsing].Array = values.release();
        Arrays[NumArraysUsing].Allocated = num;
        Arrays[NumArraysUsing].RetiredEnd = 0;
        ++NumArraysAllocated;
    }
    Current = Arrays + NumArraysUsing;
    Current->Using = 0;
    ++NumArraysUsing;
}

void tTJSVariantArrayStack::DecreaseVariantArray() {
    --NumArraysUsing;
    Current = NumArraysUsing ? Arrays + NumArraysUsing - 1 : nullptr;
}

void tTJSVariantArrayStack::InternalCompact() {
    // Registry callers may be on another thread. Only the VM owner can
    // release nonempty register tails, outside both locks. Do not move any
    // descriptor while that pass is in progress, even during a callback.
    if(OperationDisabledCount) return;
    while(NumArraysAllocated > NumArraysUsing && !Arrays[NumArraysAllocated - 1].RetiredEnd) {
        --NumArraysAllocated;
        delete[] Arrays[NumArraysAllocated].Array;
    }
    if(!NumArraysAllocated) {
        TJS_free(Arrays);
        Arrays = nullptr;
        Current = nullptr;
    }
    // Keep the descriptor backing while any frame is active. TJS_realloc does
    // not shrink it anyway; avoiding a replacement also makes compact OOM-safe.
}

void tTJSVariantArrayStack::Compact() {
    std::lock_guard<std::mutex> metadata(MetadataMutex);
    InternalCompact();
    // An immediate request must not consume an already pending deferred one:
    // the latter still compacts after the next frame has actually unwound.
}

tTJSVariantArrayStackStats tTJSVariantArrayStack::Inspect() const {
    std::lock_guard<std::mutex> metadata(MetadataMutex);
    tTJSVariantArrayStackStats result;
    result.AllocatedBlocks = NumArraysAllocated;
    result.UsingBlocks = NumArraysUsing;
    for(tjs_int i = 0; i < NumArraysAllocated; ++i) result.AllocatedSlots += Arrays[i].Allocated;
    for(tjs_int i = 0; i < NumArraysUsing; ++i) result.UsingSlots += Arrays[i].Using;
    return result;
}

static void TJSClearRegisterRange(tTJSVariant* ptr, tjs_int num, std::exception_ptr& failure) {
    for(tjs_int i = 0; i < num; ++i) {
        try { ptr[i].Clear(); }
        catch(...) { if(!failure) failure = std::current_exception(); }
    }
}

// Only the owner VM visits these values. A compact request on another
// thread may free empty register blocks, never the owner's previews.
bool tTJSVariantArrayStack::RememberLocal(tTJSVariant &slot) {
    if(!slot.CanPreviewLocal()) return false;
    if(!Previews) {
        try { Previews = std::make_unique<tTJSVariant[]>(PreviewCapacity); }
        catch(const std::bad_alloc &) { return false; }
    }
    // Never reuse a ticket, including across a compact inside a live frame.
    if(LatestPreview == INT64_MAX) return false;
    const auto ticket = ++LatestPreview;
    Previews[ticket % PreviewCapacity] = slot;
    slot.MarkReclaimed(ticket);
    return true;
}

const tTJSVariant &tTJSVariantArrayStack::DiagnosticValue(const tTJSVariant &slot) const {
    if(Previews) {
        const auto ticket = slot.ReclaimedTicket();
        if(ticket > ClearedThrough && ticket <= LatestPreview &&
           LatestPreview - ticket < PreviewCapacity)
            return Previews[ticket % PreviewCapacity];
    }
    return slot;
}

void tTJSVariantArrayStack::ClearReturned() {
    if(!RetainFrames) return;
    tjs_int blocks;
    {
        std::lock_guard<std::mutex> metadata(MetadataMutex);
        if(OperationDisabledCount) return;
        ++OperationDisabledCount;
        blocks = NumArraysAllocated;
    }
    // Reentrant calls use direct arrays until this pass has finished. A
    // nested doCompact cannot collect the same values a second time.
    Previews.reset();
    ClearedThrough = LatestPreview;
    std::exception_ptr failure;
    for(tjs_int i = blocks; i > 0; --i) {
        auto& block = Arrays[i - 1];
        if(block.RetiredEnd > block.Using)
            TJSClearRegisterRange(block.Array + block.Using, block.RetiredEnd - block.Using, failure);
        block.RetiredEnd = 0;
    }
    {
        std::lock_guard<std::mutex> metadata(MetadataMutex);
        --OperationDisabledCount;
    }
    if(failure) std::rethrow_exception(failure);
}

tTJSVariant* tTJSVariantArrayStack::Allocate(tjs_int num) {
    tTJSVariant* result;
    tjs_int reused = 0;
    {
        std::lock_guard<std::mutex> metadata(MetadataMutex);
        if(!OperationDisabledCount && num < TJS_VA_ONE_ALLOC_MAX) {
            if(!Current || Current->Using + num > Current->Allocated)
                IncreaseVariantArray(TJS_VA_ONE_ALLOC_MAX);
            result = Current->Array + Current->Using;
            if(Current->RetiredEnd > Current->Using)
                reused = std::min(num, Current->RetiredEnd - Current->Using);
            Current->Using += num;
            if(Current->Using >= Current->RetiredEnd) Current->RetiredEnd = 0;
        } else result = new tTJSVariant[num];
        ++FrameCount;
    }
    if(reused) {
        // Reclaim the overlapping slots before even untrusted bytecode can
        // read them. The new extent is live while any finalizer reenters.
        std::exception_ptr failure;
        for(tjs_int i = 0; i < reused; ++i) {
            // A remembered slot has already been cleared to void. Its
            // ticket survives allocation, but not a write (even of void).
            if(Previews && result[i].ReclaimedTicket()) continue;
            try { result[i].Clear(); }
            catch(...) { if(!failure) failure = std::current_exception(); }
        }
        if(failure) {
            try { Deallocate(num, result, false); } catch(...) {}
            std::rethrow_exception(failure);
        }
    }
    return result;
}

bool tTJSVariantArrayStack::MayRetain(tjs_int num) const {
    return RetainFrames && FrameCount > 1 && !OperationDisabledCount && num < TJS_VA_ONE_ALLOC_MAX;
}

void tTJSVariantArrayStack::Deallocate(tjs_int num, tTJSVariant* ptr, bool completed) {
    // Like the original pool, returning a successful nested frame need not
    // drop its last references. Direct frames and error unwinds stay eager.
    // The outermost return is a Web host boundary: never retain game roots
    // across separate requests, including a cancelled session.
    const bool pooled = !OperationDisabledCount && num < TJS_VA_ONE_ALLOC_MAX;
    const auto generation = TJSCompactVariantArrayMagic.load(std::memory_order_relaxed);
    const bool deferred = !OperationDisabledCount && CompactVariantArrayMagic != generation;
    const bool retain = completed && MayRetain(num) && !deferred;
    std::exception_ptr failure;
    if(!retain) TJSClearRegisterRange(ptr, num, failure);
    if(RetainFrames && !OperationDisabledCount && (FrameCount == 1 || !completed || deferred)) {
        try { ClearReturned(); } catch(...) { if(!failure) failure = std::current_exception(); }
    }
    {
        std::lock_guard<std::mutex> metadata(MetadataMutex);
        --FrameCount;
        if(pooled) {
            if(retain) Current->RetiredEnd = std::max(Current->RetiredEnd, Current->Using);
            Current->Using -= num;
            if(!Current->Using) DecreaseVariantArray();
        } else {
            delete[] ptr; // all slots are now void, including throwing Clear.
        }
        const auto latest = TJSCompactVariantArrayMagic.load(std::memory_order_relaxed);
        if(!OperationDisabledCount && CompactVariantArrayMagic != latest) {
            InternalCompact();
            CompactVariantArrayMagic = latest;
        }
    }
    if(failure) std::rethrow_exception(failure);
}

void TJSVariantArrayStackCompact() {
    TJSCompactVariantArrayMagic.fetch_add(1, std::memory_order_relaxed);
}

void TJSVariantArrayStackCompactNow() {
    // Registration and pool lifetime stay stable for this no-callback pass.
    // Allocations/deallocations take only MetadataMutex; Clear/finalizers hold
    // neither lock. This also protects other native threads' suspended pools
    // without attempting to execute their VM or clear their active registers.
    std::lock_guard<std::mutex> registry(TJSVariantArrayStackMutex);
    for(auto* stack : TJSVariantArrayStacks) stack->Compact();
}
