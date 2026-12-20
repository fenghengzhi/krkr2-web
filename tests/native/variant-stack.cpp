// GitHub-hosted only. Compile the shipped pool implementation itself with
// instrumented value/allocator boundaries. Actual TJS finalizers and suspended
// source/bytecode execution are tested separately against the shipped WASM.
#include <algorithm>
#include <atomic>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <functional>
#include <iostream>
#include <memory>
#include <mutex>
#include <new>
#include <set>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

using tjs_int = std::int32_t;
using tjs_uint = std::uint32_t;
namespace {
thread_local bool failArray = false, failTable = false;
std::atomic<unsigned> liveValues{0}, liveArrays{0}, liveTables{0}, destructorCallbacks{0};
struct alignas(std::max_align_t) TableSize { std::size_t bytes; };
}
namespace TJS {
struct tTJSVariant {
    int value = 0;
    std::function<void()> finalize;
    tTJSVariant() { ++liveValues; }
    std::int64_t ticket = 0;
    bool CanPreviewLocal() const { return !finalize && value != 0; }
    void MarkReclaimed(std::int64_t next) { Clear(); ticket = next; }
    std::int64_t ReclaimedTicket() const { return ticket; }
    ~tTJSVariant() {
        if(finalize) ++destructorCallbacks;
        try { Clear(); } catch(...) { std::terminate(); }
        --liveValues;
    }
    // Match real tTJSVariant::Clear: publish void before invoking a callback,
    // so even an exception leaves the cell safe for eventual array deletion.
    void Clear() {
        value = 0;
        ticket = 0;
        auto callback = std::move(finalize);
        finalize = {};
        if(callback) callback();
    }
    static void* operator new[](std::size_t size) {
        if(failArray) { failArray = false; throw std::bad_alloc(); }
        void* result = ::operator new(size);
        ++liveArrays;
        return result;
    }
    static void operator delete[](void* pointer) noexcept {
        --liveArrays;
        ::operator delete(pointer);
    }
};
constexpr auto TJSInsufficientMem = u"out of memory";
[[noreturn]] void TJS_eTJSError(const char16_t*) { throw std::bad_alloc(); }
void TJS_free(void* pointer) {
    if(!pointer) return;
    --liveTables;
    std::free(static_cast<TableSize*>(pointer) - 1);
}
void* TJS_realloc(void* pointer, std::size_t size) {
    if(failTable) { failTable = false; return nullptr; }
    auto* previous = pointer ? static_cast<TableSize*>(pointer) - 1 : nullptr;
    if(previous && previous->bytes >= size) return pointer;
    auto* table = static_cast<TableSize*>(std::malloc(sizeof(TableSize) + size));
    if(!table) return nullptr;
    ++liveTables;
    table->bytes = size;
    if(previous) std::memcpy(table + 1, pointer, previous->bytes);
    TJS_free(pointer);
    return table + 1;
}
}
#include "tjsInterCodeExec.h"
namespace TJS {
#include "tjsVariantArrayStack.inc"

class tTJSInterCodeContext {
public:
    static bool remember(tTJSVariantArrayStack& stack, tTJSVariant& slot) {
        return stack.RememberLocal(slot);
    }
    static int diagnostic(tTJSVariantArrayStack& stack, const tTJSVariant& slot) {
        return stack.DiagnosticValue(slot).value;
    }
};
}

namespace {
using Stack = TJS::tTJSVariantArrayStack;
void empty(const Stack& stack) {
    const auto state = stack.Inspect();
    assert(state.AllocatedBlocks == 0 && state.UsingBlocks == 0);
    assert(state.AllocatedSlots == 0 && state.UsingSlots == 0);
}
void idleAndActiveBlocks() {
    Stack first, second;
    auto* a = first.Allocate(600);
    auto* b = first.Allocate(600);
    first.Deallocate(600, b); first.Deallocate(600, a);
    auto* c = second.Allocate(200);
    c[0].value = 41; c[199].value = 73;
    auto* d = second.Allocate(900);
    second.Deallocate(900, d);
    assert(first.Inspect().AllocatedBlocks == 2);
    assert(second.Inspect().AllocatedBlocks == 2);
    TJS::TJSVariantArrayStackCompactNow();
    empty(first);
    auto state = second.Inspect();
    assert(state.AllocatedBlocks == 1 && state.UsingBlocks == 1);
    assert(state.AllocatedSlots == 1024 && state.UsingSlots == 200);
    assert(c[0].value == 41 && c[199].value == 73);
    d = second.Allocate(900); d[899].value = 91;
    TJS::TJSVariantArrayStackCompactNow();
    assert(second.Inspect().AllocatedBlocks == 2);
    assert(c[199].value == 73 && d[899].value == 91);
    second.Deallocate(900, d); second.Deallocate(200, c);
    TJS::TJSVariantArrayStackCompactNow(); empty(second);
}
void finalizerReentryAndFailure() {
    Stack stack;
    auto* values = stack.Allocate(600);
    unsigned calls = 0;
    values[0].finalize = [&] {
        ++calls;
        assert(stack.Inspect().UsingSlots == 600);
        Stack transient;
        auto* temporary = transient.Allocate(20);
        transient.Deallocate(20, temporary);
        auto* inner = stack.Allocate(800);
        inner[799].value = 77;
        inner[0].finalize = [&] {
            ++calls;
            TJS::TJSVariantArrayStackCompactNow();
            assert(stack.Inspect().UsingSlots == 1400);
        };
        TJS::TJSVariantArrayStackCompactNow(); empty(transient);
        assert(inner[799].value == 77);
        stack.Deallocate(800, inner);
        TJS::TJSVariantArrayStackCompactNow();
        assert(stack.Inspect().AllocatedBlocks == 1);
    };
    values[1].finalize = [&] { ++calls; throw std::runtime_error("primary finalizer"); };
    values[2].finalize = [&] { ++calls; TJS::TJSVariantArrayStackCompact(); };
    bool failed = false;
    try { stack.Deallocate(600, values); }
    catch(const std::runtime_error& error) { failed = std::string(error.what()) == "primary finalizer"; }
    assert(failed && calls == 4);
    empty(stack); // Last Clear requested deferred compaction, after all cells became void.
    assert(destructorCallbacks == 0);
}
void allocationFailuresAndNoAllocateCompact() {
    Stack stack;
    auto* outer = stack.Allocate(600); outer[599].value = 123;
    for(bool arrayFailure : {true, false}) {
        failArray = arrayFailure; failTable = !arrayFailure;
        bool failed = false;
        try { stack.Allocate(600); } catch(const std::bad_alloc&) { failed = true; }
        assert(failed && !failArray && !failTable);
        const auto state = stack.Inspect();
        assert(state.AllocatedBlocks == 1 && state.UsingSlots == 600);
        assert(outer[599].value == 123);
        assert(liveArrays == 1 && liveTables == 1 && liveValues == 1024);
    }
    auto* extra = stack.Allocate(600); stack.Deallocate(600, extra);
    failArray = failTable = true;
    TJS::TJSVariantArrayStackCompactNow();
    assert(failArray && failTable); // No allocation or realloc attempt while reclaiming.
    assert(stack.Inspect().AllocatedBlocks == 1 && outer[599].value == 123);
    stack.Deallocate(600, outer); TJS::TJSVariantArrayStackCompactNow(); empty(stack);
    assert(failArray && failTable);
    failArray = failTable = false;
}
void directLargeFrame() {
    Stack stack;
    auto* pooled = stack.Allocate(100);
    TJS::TJSVariantArrayStackCompact();
    TJS::TJSVariantArrayStackCompactNow();
    stack.Deallocate(100, pooled);
    empty(stack); // Immediate compact must not swallow the deferred request.
    auto* large = stack.Allocate(1024);
    large[1023].value = 63;
    TJS::TJSVariantArrayStackCompactNow(); empty(stack);
    assert(large[1023].value == 63);
    unsigned finalized = 0;
    large[0].finalize = [&] { ++finalized; TJS::TJSVariantArrayStackCompactNow(); };
    stack.Deallocate(1024, large);
    assert(finalized == 1 && liveValues == 0 && liveArrays == 0);
}
void returnedGameRegisters() {
    Stack stack(true);
    auto* outer = stack.Allocate(80);
    outer[79].value = 12;
    auto* values = stack.Allocate(120);
    unsigned calls = 0;
    values[0].value = 51;
    values[0].finalize = [&] { ++calls; assert(stack.Inspect().UsingSlots == 81); };
    values[119].finalize = [&] {
        ++calls;
        auto* nested = stack.Allocate(10);
        nested[3].value = 19;
        stack.ClearReturned();
        TJS::TJSVariantArrayStackCompactNow();
        assert(nested[3].value == 19 && outer[79].value == 12);
        stack.Deallocate(10, nested);
    };
    stack.Deallocate(120, values);
    assert(calls == 0);
    auto* reuse = stack.Allocate(1);
    assert(calls == 1 && reuse == values && !reuse->value);
    stack.Deallocate(1, reuse);
    auto* extra = stack.Allocate(960);
    extra[959].finalize = [&] {
        ++calls;
        // No pool growth before the first release. Allow the nested direct
        // array in the remaining active block's finalizer.
        assert(failArray && failTable);
        failArray = failTable = false;
    };
    stack.Deallocate(960, extra);
    // The global sweep cannot run the owning VM's callbacks, even for a
    // returned whole block. An explicit collection on the owner can.
    TJS::TJSVariantArrayStackCompactNow();
    assert(calls == 1 && stack.Inspect().AllocatedBlocks == 2);
    failArray = failTable = true;
    stack.ClearReturned();
    TJS::TJSVariantArrayStackCompactNow();
    assert(calls == 3 && stack.Inspect().AllocatedBlocks == 1);
    assert(stack.Inspect().UsingSlots == 80 && outer[79].value == 12);
    auto* pending = stack.Allocate(2);
    pending[1].finalize = [&] { ++calls; };
    stack.Deallocate(2, pending);
    assert(calls == 3);
    stack.Deallocate(80, outer);
    assert(calls == 4);
    TJS::TJSVariantArrayStackCompactNow(); empty(stack);
}
void reclaimedLocalPreviews() {
    using Context = TJS::tTJSInterCodeContext;
    Stack stack(true);
    auto* root = stack.Allocate(10);
    auto* old = stack.Allocate(3);
    old[0].value = 41;
    failArray = true;
    assert(!Context::remember(stack, old[0]) && old[0].value == 41);
    assert(Context::remember(stack, old[0]));
    old[1].value = 11;
    assert(Context::remember(stack, old[1]));
    int calls = 0;
    old[2].finalize = [&] { ++calls; };
    assert(!Context::remember(stack, old[2]));
    stack.Deallocate(3, old);
    auto* active = stack.Allocate(3);
    assert(active == old && calls == 1);
    assert(active[0].value == 0 && Context::diagnostic(stack, active[0]) == 41);
    active[1].Clear();
    assert(Context::diagnostic(stack, active[1]) == 0);
    auto* younger = stack.Allocate(66);
    for(int i = 0; i < 66; ++i) {
        younger[i].value = i + 1;
        assert(Context::remember(stack, younger[i]));
    }
    assert(Context::diagnostic(stack, active[0]) == 0);
    assert(Context::diagnostic(stack, younger[1]) == 0);
    assert(Context::diagnostic(stack, younger[2]) == 3);
    assert(Context::diagnostic(stack, younger[65]) == 66);
    stack.ClearReturned();
    younger[0].value = 87;
    assert(Context::remember(stack, younger[0]));
    assert(Context::diagnostic(stack, younger[65]) == 0);
    assert(Context::diagnostic(stack, younger[0]) == 87);
    stack.Deallocate(66, younger, false);
    stack.Deallocate(3, active);
    stack.Deallocate(10, root);
    TJS::TJSVariantArrayStackCompactNow();
    empty(stack);
    assert(liveArrays == 0 && liveValues == 0);
}
void returnedRegisterFailure() {
    for(bool compact : {false, true}) {
        Stack stack(true);
        auto* outer = stack.Allocate(25);
        auto* child = stack.Allocate(10);
        unsigned calls = 0;
        child[0].finalize = [&] { ++calls; throw std::runtime_error("returned first"); };
        child[1].finalize = [&] { ++calls; throw std::runtime_error("returned second"); };
        stack.Deallocate(10, child);
        assert(calls == 0);
        bool failed = false;
        try {
            if(compact) stack.ClearReturned();
            else stack.Allocate(10);
        } catch(const std::runtime_error& error) { failed = std::string(error.what()) == "returned first"; }
        assert(failed && calls == 2 && stack.Inspect().UsingSlots == 25);
        child = stack.Allocate(10);
        child[3].finalize = [&] { ++calls; };
        stack.Deallocate(10, child, false); // script failure cleans up immediately
        assert(calls == 3);
        child = stack.Allocate(10);
        child[7].finalize = [&] { ++calls; };
        TJS::TJSVariantArrayStackCompact();
        stack.Deallocate(10, child);
        assert(calls == 4);
        stack.Deallocate(25, outer);
        TJS::TJSVariantArrayStackCompactNow(); empty(stack);
    }
}
void suspendedOwnerOnAnotherThread() {
    std::atomic<Stack*> observed{nullptr};
    std::atomic<bool> resume{false};
    std::thread owner([&] {
        Stack stack;
        auto* outer = stack.Allocate(700); outer[699].value = 97;
        auto* extra = stack.Allocate(700); stack.Deallocate(700, extra);
        observed.store(&stack, std::memory_order_release);
        while(!resume.load(std::memory_order_acquire)) std::this_thread::yield();
        assert(outer[699].value == 97);
        stack.Deallocate(700, outer);
    });
    Stack* stack;
    while(!(stack = observed.load(std::memory_order_acquire))) std::this_thread::yield();
    TJS::TJSVariantArrayStackCompactNow();
    const auto state = stack->Inspect();
    assert(state.AllocatedBlocks == 1 && state.UsingSlots == 700);
    resume.store(true, std::memory_order_release); owner.join();
}
void concurrentRegistryAndMetadata() {
    std::atomic<bool> go{false}, done{false};
    std::thread collector([&] {
        while(!go.load()) std::this_thread::yield();
        while(!done.load()) {
            TJS::TJSVariantArrayStackCompact();
            TJS::TJSVariantArrayStackCompactNow();
            std::this_thread::yield();
        }
    });
    std::vector<std::thread> owners;
    for(unsigned id = 0; id < 4; ++id) owners.emplace_back([&, id] {
        while(!go.load()) std::this_thread::yield();
        for(unsigned iteration = 0; iteration < 200; ++iteration) {
            Stack stack(iteration % 2 == 0);
            auto* outer = stack.Allocate(600);
            outer[599].value = static_cast<int>(id + 100);
            auto* inner = stack.Allocate(700);
            inner[0].finalize = [&] {
                Stack nested;
                auto* value = nested.Allocate(1);
                nested.Deallocate(1, value);
                TJS::TJSVariantArrayStackCompactNow();
            };
            stack.Deallocate(700, inner);
            assert(outer[599].value == static_cast<int>(id + 100));
            stack.Deallocate(600, outer);
        }
    });
    go.store(true);
    for(auto& owner : owners) owner.join();
    done.store(true); collector.join();
}
}
int main() {
    const auto* hosted = std::getenv("GITHUB_ACTIONS");
    const auto* runner = std::getenv("RUNNER_ENVIRONMENT");
    if(!hosted || std::string(hosted) != "true" || !runner || std::string(runner) != "github-hosted") {
        std::cerr << "This executable may run only on GitHub-hosted Actions.\n";
        return 77;
    }
    idleAndActiveBlocks();
    finalizerReentryAndFailure();
    allocationFailuresAndNoAllocateCompact();
    directLargeFrame();
    returnedGameRegisters();
    reclaimedLocalPreviews();
    returnedRegisterFailure();
    suspendedOwnerOnAnotherThread();
    concurrentRegistryAndMetadata();
    assert(liveArrays == 0 && liveValues == 0 && liveTables == 0 && destructorCallbacks == 0);
    std::cout << "PASS: 9 production variant-pool scenarios, including diagnostic locals, throwing cleanup and concurrent registry\n";
}
