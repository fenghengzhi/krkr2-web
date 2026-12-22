#include <emscripten.h>
#if KRKR_ASYNCIFY
#include <emscripten/fiber.h>
#endif
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <initializer_list>
#include <list>
#include <malloc.h>
#include <map>
#include <set>
#include <memory>
#include <new>
#include <stdexcept>
#include <vector>
#include <string>
#include "tjs.h"
#include "tjsObject.h"
#include "tjsError.h"
#include "tjsMessage.h"
#include "tjsInterCodeExec.h"
#include "tjsDictionary.h"
#include "tjsArray.h"
#include "tjsRandomGenerator.h"
#include "tjsNative.h"
#include "tjsInterCodeGen.h"
#include "tjsDebug.h"
#include "tjsBinarySerializer.h"
#include "scripts.h"
#include "ExecutionBudget.h"
#include "WebHost.h"
#include "NativeOwnership.h"
#include "TvpMessages.h"
#include "TjsMessages.h"

using namespace TJS;
namespace TJS {
unsigned TJSGetPendingDestructions();
unsigned TJSGetDestructionDepth();
unsigned TJSGetPeakDestructionDepth();
unsigned TJSGetQueuedDestructions();
unsigned TJSGetLiveDispatchObjects();
unsigned TJSGetLiveChainHints();
unsigned TJSGetChainHits();
unsigned TJSGetChainMissesSkipped();
}
#define API extern "C" EMSCRIPTEN_KEEPALIVE

namespace {
bool shuttingDown = false;
// While a host import is suspended only collect its field values. Creating
// Array/Dictionary instances enters the VM's native class dispatch, which
// belongs on the original execution stack after dispatch_host_raw returns.
struct PendingContainer {
    krkr::TemporaryMemory storage;
    tTJSVariant* destination;
    bool array;
    std::vector<tTJSVariant> fields;
    std::vector<ttstr> names;
    PendingContainer(tTJSVariant* target, bool list, unsigned count)
        : destination(target), array(list) {
        storage.reserve(1, sizeof(PendingContainer));
        storage.reserve(count, sizeof(tTJSVariant) + (list ? 0 : sizeof(ttstr)));
        fields.resize(count);
        if(!list) names.resize(count);
    }
};

struct Reply {
    static constexpr unsigned maxArguments = 1000000;
    int kind = 0; // value/error/invoke/source/bytecode; 10 = TVP, 11 = literal TJS error
    tTJSVariant value;
    krkr::TemporaryMemory argumentStorage;
    std::vector<tTJSVariant> args;
    ttstr name;
    int line = 0;
    ttstr trace;
    tTJSVariant context;
    bool expression = false;
    std::vector<std::unique_ptr<PendingContainer>> containers;

    void finishContainers() {
        // The writer records each parent before its children. Build the
        // children first, keeping each parent's field order unchanged.
        // No native recursion or pending state shared across replies.
        while(!containers.empty()) {
            auto& item = *containers.back();
            krkr_vm_check_cancellation();
            krkr::NativeOwner<iTJSDispatch2> object(item.array
                ? TJSCreateArrayObject() : TJSCreateDictionaryObject());
            constexpr auto flags = TJS_MEMBERENSURE | TJS_IGNOREPROP;
            for(unsigned i = 0; i < item.fields.size(); ++i) {
                if(i && !(i % 256)) krkr_vm_check_cancellation();
                const auto status = item.array
                    ? object->PropSetByNum(flags, static_cast<tjs_int>(i), &item.fields[i], object.get())
                    : object->PropSet(flags, item.names[i].c_str(), nullptr, &item.fields[i], object.get());
                if(TJS_FAILED(status)) TJSThrowFrom_tjs_error(status);
            }
            *item.destination = tTJSVariant(object.get(), object.get());
            containers.pop_back();
        }
    }
};

ttstr formatTvpReply(const Reply& reply) {
    if(reply.kind != 10 || reply.args.size() > 2)
        TJS_eTJSError(u"Invalid typed TVP message arguments");
    ttstr parameters[2];
    for(std::size_t i = 0; i < reply.args.size(); ++i) {
        // Only primitive strings cross this private boundary. Formatting must
        // never execute a conversion/getter on a suspended script object.
        if(reply.args[i].Type() != tvtString)
            TJS_eTJSError(u"Invalid typed TVP message parameter");
        parameters[i] = reply.args[i];
    }
    return krkr::formatTvpMessage(reply.name.c_str(), parameters, reply.args.size());
}
ttstr formatTjsReply(const Reply& reply) {
    if(reply.kind != 11 || !reply.args.empty())
        TJS_eTJSError(u"Invalid typed TJS message arguments");
    return krkr::formatTjsMessage(reply.name.c_str());
}
void throwReplyError(const Reply& reply) {
    if(reply.kind == 1) TJS_eTJSError(ttstr(reply.value));
    if(reply.kind == 10) TJS_eTJSError(formatTvpReply(reply));
    if(reply.kind == 11) TJS_eTJSError(formatTjsReply(reply));
}

struct Vm;
struct WeakOwner {
    Vm* vm;
    unsigned id;
    tTJSCustomObject* owner;
    bool boundContext;
    tTJSObjectObserver observer;
    WeakOwner(Vm* vm, unsigned id, tTJSCustomObject* owner, bool boundContext)
        : vm(vm), id(id), owner(owner), boundContext(boundContext), observer(Expired, this) {}
    static void Expired(void* context) noexcept;
};

// Unlike WeakOwner, this record survives successful script/native invalidation.
// Neither record owns its instance. The separate destruction observer prevents
// a retired Layer's resource registration from changing operation identity.
struct ObjectIdentity {
    Vm* vm;
    unsigned id;
    tTJSCustomObject* owner;
    bool boundContext;
    tTJSObjectIdentityObserver observer;
    ObjectIdentity(Vm* vm, unsigned id, tTJSCustomObject* owner, bool boundContext)
        : vm(vm), id(id), owner(owner), boundContext(boundContext), observer(Expired, this) {}
    static void Expired(void* context) noexcept;
};

// The owner is observed, while the dependent has an independent native lease.
// Notifications only mark work; invalidation can run script and belongs in a
// normal host/VM boundary, never in the observer's noexcept callback.
struct DependentOwner {
    krkr::NativeOwner<tTJSCustomObject> object;
    bool queued = false;
    bool invalidate = true;
    tTJSObjectObserver ownerObserver;
    tTJSObjectObserver dependentObserver;
    explicit DependentOwner(tTJSCustomObject* value)
        : object(value), ownerObserver(OwnerExpired, this), dependentObserver(DependentExpired, this) {
        value->AddRef();
    }
    static void OwnerExpired(void* context) noexcept {
        static_cast<DependentOwner*>(context)->queued = true;
    }
    static void DependentExpired(void* context) noexcept {
        auto* record = static_cast<DependentOwner*>(context);
        record->invalidate = false;
        record->queued = true;
    }
};

struct Vm {
    tTJS* engine = nullptr;
    std::unique_ptr<iTJSConsoleOutput> console;
    std::map<unsigned, tTJSVariant> handles;
    std::set<unsigned> released;
    bool drainingReleased = false;
    unsigned nextHandle = 1;
    tjs_uint64 nextStorageSelector = 1;
    tjs_int32 phaseVocoderClassId = -1;
    std::map<unsigned, std::unique_ptr<WeakOwner>> owners;
    unsigned nextOwner = 1;
    // One borrowed view of up to 16 key/value pairs from a live data reply.
    unsigned scalarWords[16 * 4];
    bool ownerUpgradeFailed = false;
    std::map<unsigned, std::unique_ptr<ObjectIdentity>> identities;
    unsigned nextIdentity = 1;
    bool identityObserveFailed = false;
    bool identityUpgradeFailed = false;
    unsigned nextDependent = 1;
    std::map<unsigned, std::unique_ptr<DependentOwner>> dependents;
    std::set<tTJSVariant*> nativeStates; // non-owning; native instances/delegates own the variants
    ~Vm() {
        krkr::CleanupErrors cleanup;
        cleanup.suppress();
        // A stopped session must not start asynchronous host work while freeing
        // its memory. Explicit TJS invalidate still runs normally during execution.
        const bool previousShutdown = shuttingDown;
        shuttingDown = true;
        struct ShutdownScope {
            bool previous;
            ~ShutdownScope() { shuttingDown = previous; }
        } shutdown{previousShutdown};
        if(engine) engine->SetConsoleOutput(nullptr);
        // Terminal VM retirement closes all identities before any roots or
        // resources are released. Signals only remove metadata, never TJS work.
        while(!identities.empty()) {
            const auto id = identities.begin()->first;
            ObjectIdentity::Expired(identities.begin()->second.get());
            identities.erase(id);
        }
        // Revoke host registrations before dropping the VM's remaining roots.
        // The synchronous signal only detaches host state, never executes TJS.
        while(!owners.empty()) {
            const auto id = owners.begin()->first;
            WeakOwner::Expired(owners.begin()->second.get());
            owners.erase(id); // the host may already have removed this token
        }
        // Native private state can deliberately retain its own script owner.
        // Terminal disposal must sever these edges even when no global/handle
        // still points into the cycle. Script callbacks are already suppressed.
        while(!nativeStates.empty()) {
            auto* state = *nativeStates.begin();
            nativeStates.erase(nativeStates.begin());
            // Copy before clearing the field: releasing the last reference can
            // destroy the containing native instance and its variant member.
            tTJSVariant pending(*state);
            try { state->Clear(); } catch(...) {}
            try { pending.Clear(); } catch(...) {}
        }
        // All script execution is suppressed for terminal VM disposal. Detach
        // both notifications before releasing the dependent's extra reference.
        dependents.clear();
        handles.clear();
        if(engine) {
            // Clearing globals may fail to allocate its temporary release
            // list. Engine destruction still performs the final forced release.
            auto* owned = engine;
            engine = nullptr;
            try { owned->Shutdown(); } catch(...) {}
            owned->Release();
        }
    }
    void flushReleased() {
        if(drainingReleased) return;
        drainingReleased = true;
        struct DrainScope {
            bool& active;
            ~DrainScope() { active = false; }
        } drain{drainingReleased};
        krkr::CleanupErrors cleanup;
        std::exception_ptr primary;
        while(true) {
            auto pending = std::find_if(dependents.begin(), dependents.end(),
                [](const auto& item) { return item.second->queued; });
            if(pending != dependents.end()) {
                auto node = dependents.extract(pending);
                auto& record = *node.mapped();
                record.ownerObserver.Detach();
                record.dependentObserver.Detach();
                try {
                    if(record.invalidate) {
                        auto status = record.object->Invalidate(0, nullptr, nullptr, record.object.get());
                        if(TJS_FAILED(status)) TJSThrowFrom_tjs_error(status, nullptr);
                    }
                } catch(...) { if(!primary) primary = std::current_exception(); }
                continue;
            }
            if(released.empty()) break;
            const auto id = *released.begin();
            released.erase(id);
            // Revoke the ID before finalization. A host callback can retain,
            // inspect or release handles while Clear is suspended; none may
            // find the retiring node or invalidate an iterator held here.
            auto node = handles.extract(id);
            if(node.empty()) continue;
            try { node.mapped().Clear(); }
            catch(...) { if(!primary) primary = std::current_exception(); }
        }
        // A failed finalizer must not strand later releases. Nested host calls
        // append work for this same drain instead of recursively draining it.
        if(primary) { cleanup.suppress(); std::rethrow_exception(primary); }
        cleanup.rethrow();
    }
};

EM_JS(void, owner_invalidated, (Vm* vm, unsigned id), {
    Module['objectInvalidated']?.(vm, id);
});
void WeakOwner::Expired(void* context) noexcept {
    auto* record = static_cast<WeakOwner*>(context);
    record->observer.Detach();
    record->owner = nullptr;
    auto* vm = record->vm;
    const auto id = record->id;
    // JavaScript may synchronously erase this record. Do not touch it again.
    owner_invalidated(vm, id);
}

EM_JS(void, object_destroyed, (Vm* vm, unsigned id), {
    Module['objectDestroyed']?.(vm, id);
});
void ObjectIdentity::Expired(void* context) noexcept {
    auto* record = static_cast<ObjectIdentity*>(context);
    record->observer.Detach();
    record->owner = nullptr;
    auto* vm = record->vm;
    const auto id = record->id;
    // Runtime erases this record synchronously. Do not read it after the signal.
    object_destroyed(vm, id);
}

#if KRKR_ASYNCIFY
// Emscripten 6.0.9 allocateData calls malloc after starting the host operation
// and entering Unwinding, without checking for zero. Reserve in C++ first so
// allocation failure is catchable before any asynchronous callback starts.
// The pinned wasm32 Asyncify data header is shared with emscripten/fiber.h.
static_assert(sizeof(asyncify_data_t) == 12 && sizeof(void*) == 4);
EM_JS_DEPS(krkr_asyncify_reservation, "$Asyncify");
EM_JS(int, prepare_asyncify_reservation, (unsigned headerSize, unsigned stackSize), {
    if (headerSize !== 12 || Asyncify.StackSize !== stackSize ||
        Asyncify.state !== Asyncify.State.Normal || Asyncify.currData ||
        Asyncify['krkrReservedData']) return 0;
    if (!Asyncify['krkrReservationHook']) {
        // Create the slot before C++ owns an allocation. Publication after a
        // successful malloc only updates this existing numeric property.
        Asyncify['krkrReservedData'] = 0;
        Asyncify['krkrReservationHook'] = () => {
            const pointer = Asyncify['krkrReservedData'];
            // A missing reservation means an unguarded import or changed
            // toolchain contract. Never fall back to unchecked malloc.
            if (!pointer || Asyncify.state !== Asyncify.State.Unwinding || Asyncify.currData)
                abort('Asyncify suspension has no exclusive reserved stack');
            Asyncify.setDataHeader(pointer, pointer + headerSize, stackSize);
            Asyncify.setDataRewindFunc(pointer);
            // Transfer ownership only after the complete header is ready.
            // handleSleep frees this allocation when it stops rewinding.
            Asyncify['krkrReservedData'] = 0;
            return pointer;
        };
        Asyncify.allocateData = Asyncify['krkrReservationHook'];
    }
    return Asyncify.allocateData === Asyncify['krkrReservationHook'] ? 1 : 0;
});
EM_JS(void, publish_asyncify_reservation, (void* pointer), {
    Asyncify['krkrReservedData'] = pointer;
});
EM_JS(int, discard_asyncify_reservation, (void* pointer), {
    const reserved = Asyncify['krkrReservedData'];
    if (!reserved) return 0; // consumed; Emscripten owns/free'd the allocation
    if (reserved !== pointer) abort('Asyncify suspension reservation ownership changed');
    Asyncify['krkrReservedData'] = 0;
    return 1;
});
#endif

class AsyncifyReservation {
#if KRKR_ASYNCIFY
    void* data = nullptr;
#endif
public:
    AsyncifyReservation() {
#if KRKR_ASYNCIFY
        if(!prepare_asyncify_reservation(sizeof(asyncify_data_t), KRKR_ASYNCIFY_STACK_SIZE))
            throw std::logic_error("Asyncify suspension is unavailable in the current state");
        data = std::malloc(sizeof(asyncify_data_t) + KRKR_ASYNCIFY_STACK_SIZE);
        if(!data) throw std::bad_alloc();
        publish_asyncify_reservation(data);
#endif
    }
    ~AsyncifyReservation() noexcept {
#if KRKR_ASYNCIFY
        // Asyncify skips this scope's exit while unwinding, restores its locals
        // on rewind, then resumes after the raw import. Never free the restored
        // pointer if allocateData already consumed it; the normal glue did so.
        if(data && discard_asyncify_reservation(data)) std::free(data);
#endif
    }
    AsyncifyReservation(const AsyncifyReservation&) = delete;
    AsyncifyReservation& operator=(const AsyncifyReservation&) = delete;
};

// All VM execution is serialized by the owning Worker. Nested TJS callbacks
// are invoked here, after the JS import returns, so no JS frame needs suspending.
EM_JS(int, cancellation_requested, (), {
    return Module['shouldCancel']() ? 1 : 0;
});
// The only arguments on this path are already integers and borrowed UTF-16
// strings. No conversion, allocation of a native handle or JS-to-VM call is
// allowed. NaN declines the call before any state change.
EM_JS(double, dispatch_integer, (Vm* vm, const tjs_char* name, unsigned length, int id, const tjs_char* key, int sizeOrToken), {
    const read = Module['immediateInteger'];
    if (!read) return NaN;
    try {
        const value = read(vm, name, length, id, key, sizeOrToken);
        return Number.isSafeInteger(value) ? value : NaN;
    } catch (_) { return NaN; }
});

bool canReadImmediately(const Vm* vm) {
    // Releasing a handle or invalidating a dependent can reenter the host.
    // Preserve dispatch_host's normal ordering, including cleanup errors.
    if(vm->drainingReleased || !vm->released.empty()) return false;
    for(const auto& item : vm->dependents) if(item.second->queued) return false;
    return true;
}

bool immediateInteger(Vm* vm, const ttstr& name, tTJSVariant& owner, tTJSVariant& argument,
                      tTJSVariant* result) {
    if(owner.Type() != tvtInteger) return false;
    const auto id = owner.AsInteger();
    if(id <= 0 || id > 0x7fffffff) return false;
    const tjs_char* key = nullptr;
    int sizeOrToken;
    if(name == u"KAG.step") {
        if(argument.Type() != tvtInteger) return false;
        const auto token = argument.AsInteger();
        if(token < 0 || token > 0x7fffffff) return false;
        sizeOrToken = static_cast<int>(token);
    } else if(name == u"Layer.get" || name == u"KAG.get") {
        if(argument.Type() != tvtString) return false;
        const auto property = argument.AsStringNoAddRef();
        if(!property || !property->GetLength() || property->GetLength() > 64) return false;
        key = property->operator const tjs_char*();
        sizeOrToken = static_cast<int>(property->GetLength());
    } else return false;
    if(!canReadImmediately(vm)) return false;
    const auto value = dispatch_integer(vm, name.c_str(), name.GetLen(), static_cast<int>(id), key, sizeOrToken);
    if(value != value) return false;
    krkr_vm_check_cancellation();
    if(result) *result = static_cast<tjs_int64>(value);
    return true;
}
// Pixel values are unsigned RGB or one byte. A missing optional reader,
// a native lifetime boundary or a bad coordinate uses normal dispatch.
EM_JS(int, dispatch_pixel, (Vm* vm, int id, int x, int y, int plane), {
    const read = Module['immediatePixel'];
    if (!read) return -1;
    try {
        const value = read(vm, id, x, y, plane);
        return Number.isInteger(value) && value >= 0 && value <= (plane === 0 ? 0xffffff : 255) ? value : -1;
    } catch (_) { return -1; }
});
bool tryPixelRead(Vm* vm, int id, int x, int y, int plane, tTJSVariant* result) {
    if(!canReadImmediately(vm)) return false;
    const int value = dispatch_pixel(vm, id, x, y, plane);
    if(value < 0) return false;
    krkr_vm_check_cancellation();
    *result = static_cast<tjs_int>(value);
    return true;
}
bool immediatePixel(Vm* vm, tTJSVariant** args, tTJSVariant* result) {
    if(!result || args[1]->Type() != tvtInteger || args[2]->Type() != tvtInteger ||
       args[3]->Type() != tvtInteger || args[4]->Type() != tvtString) return false;
    const auto id = args[1]->AsInteger();
    const auto* field = args[4]->AsStringNoAddRef();
    if(id <= 0 || id > 0x7fffffff || !field) return false;
    const auto* name = field->operator const tjs_char*();
    int plane;
    if(field->GetLength() == 4 && !TJS_strcmp(name, u"main")) plane = 0;
    else if(field->GetLength() == 4 && !TJS_strcmp(name, u"mask")) plane = 1;
    else if(field->GetLength() == 8 && !TJS_strcmp(name, u"province")) plane = 2;
    else return false;
    // Match Layer.pixelGet's signed low 32 bits without a round trip
    // through a JS double, including coordinates outside the safe range.
    return tryPixelRead(vm, static_cast<int>(id), static_cast<int>(args[2]->AsInteger()),
                        static_cast<int>(args[3]->AsInteger()), plane, result);
}
EM_JS(int, dispatch_layer_setting, (Vm* vm, int id, const tjs_char* key, unsigned length, int value), {
    const set = Module['immediateLayerSet'];
    if (!set) return 0;
    try { return set(vm, id, key, length, value) === true ? 1 : 0; }
    catch (_) { return -1; }
});
bool immediateLayerSet(Vm* vm, tTJSVariant** args) {
    // TJS already converted the value. Narrow only the copy offered to
    // the host; a declined operation still needs the original variants.
    if(args[1]->Type() != tvtInteger || args[2]->Type() != tvtString ||
       args[3]->Type() != tvtInteger || !canReadImmediately(vm)) return false;
    const auto id = args[1]->AsInteger();
    const auto* field = args[2]->AsStringNoAddRef();
    if(id <= 0 || id > 0x7fffffff || !field || !field->GetLength() || field->GetLength() > 64) return false;
    const int status = dispatch_layer_setting(vm, static_cast<int>(id), field->operator const tjs_char*(),
        field->GetLength(), static_cast<int>(args[3]->AsInteger()));
    // An exception is not a miss. Never repeat a possibly completed write.
    if(status < 0) TJS_eTJSError(u"Immediate Layer setting failed");
    return status == 1;
}
bool repeatedTimerZero(Vm* vm, tjs_int64 id, tjs_real interval) {
    // The Timer setter has already done TJS Real conversion. Never coerce
    // another argument here or treat a rounded positive interval as zero.
    if(id <= 0 || id > 0x7fffffff || interval != 0 || std::signbit(interval) || !canReadImmediately(vm)) return false;
    constexpr tjs_char name[] = u"Events.set";
    if(dispatch_integer(vm, name, sizeof(name) / sizeof(*name) - 1, static_cast<int>(id), nullptr, 0) != 1)
        return false;
    krkr_vm_check_cancellation();
    return true;
}
bool repeatedTimerZero(Vm* vm, tTJSVariant** args) {
    if(args[1]->Type() != tvtInteger || args[2]->Type() != tvtString || args[3]->Type() != tvtReal) return false;
    const auto* key = args[2]->AsStringNoAddRef();
    return key && key->GetLength() == 8 && !TJS_strcmp(key->operator const tjs_char*(), u"interval") &&
        repeatedTimerZero(vm, args[1]->AsInteger(), args[3]->AsReal());
}
// Enter the native continuation for every event. Its empty case can
// finish here only after the preceding host call's release drain. The
// session consumes the issued token on success and never on a miss.
bool emptyCheckpoint(Vm* vm, const ttstr& name, tTJSVariant& token, tTJSVariant* result) {
    if(token.Type() != tvtInteger) return false;
    const auto id = token.AsInteger();
    if(id <= 0 || id > 0x7fffffff || !canReadImmediately(vm)) return false;
    if(dispatch_integer(vm, name.c_str(), name.GetLen(), static_cast<int>(id), nullptr, 0) != 0)
        return false;
    krkr_vm_check_cancellation();
    if(result) *result = static_cast<tjs_int>(0);
    return true;
}
EM_ASYNC_JS(Reply*, dispatch_host_raw, (Vm* vm, const tjs_char* name, unsigned length, int count, tTJSVariant** args), {
    try { return await Module['hostCall'](vm, name, length, count, args); }
    catch(error) {
        if(Module['shouldCancel']()) return 0;
        throw error;
    }
});
Reply* dispatch_host(Vm* vm, const tjs_char* name, unsigned length, int count, tTJSVariant** args) {
    krkr::CleanupErrors cleanup;
    std::unique_ptr<Reply> reply;
    try {
        {
            AsyncifyReservation reservation;
            reply.reset(dispatch_host_raw(vm, name, length, count, args));
        }
        krkr_vm_check_cancellation();
        if(reply) {
            try {
                throwReplyError(*reply);
                reply->finishContainers();
            }
            catch(const eTJSError& error) {
                // Classify the failing operation, never its translated text.
                // Keep ordinary host errors and cleanup failures distinct.
                constexpr tjs_char console[] = u"Runtime.console";
                if(length == sizeof(console) / sizeof(*console) - 1 &&
                   std::equal(name, name + length, console))
                    throw eTJSConsoleError(error.GetMessage());
                throw;
            }
        }
    } catch(...) {
        auto primary = std::current_exception();
        cleanup.suppress();
        try { vm->flushReleased(); } catch(...) {}
        std::rethrow_exception(primary);
    }
    vm->flushReleased();
    cleanup.rethrow();
    return reply.release();
}
EM_ASYNC_JS(int, yield_host_raw, (int phase), {
    await new Promise(resolve => setTimeout(resolve, 0));
    try { await Module['onYield'](phase); }
    catch(error) { if(!Module['shouldCancel']()) throw error; }
    return Module['shouldCancel']() ? 1 : 0;
});
int yield_host(int phase) {
    AsyncifyReservation reservation;
    return yield_host_raw(phase);
}

unsigned instructionCount = 0;
double deadline = 0;
int compilerPhase = 0;

class MemoryStream : public tTJSBinaryStream {
public:
    std::vector<unsigned char> data;
    size_t position = 0;
    tjs_uint64 Seek(tjs_int64 offset, tjs_int whence) override {
        const auto base = whence == SEEK_SET ? 0 : whence == SEEK_CUR ? position : data.size();
        if(offset < 0 && static_cast<tjs_uint64>(-offset) > base) TJS_eTJSError(u"Invalid seek");
        position = base + offset;
        return position;
    }
    tjs_uint Read(void* buffer, tjs_uint size) override {
        size = static_cast<tjs_uint>(std::min<size_t>(size, data.size() - std::min(position, data.size())));
        if(size) std::memcpy(buffer, data.data() + position, size);
        position += size;
        return size;
    }
    tjs_uint Write(const void* buffer, tjs_uint size) override {
        if(position + size > 64 * 1024 * 1024) TJS_eTJSError(u"Bytecode exceeds 64 MiB limit");
        if(position + size > data.size()) data.resize(position + size);
        if(size) std::memcpy(data.data() + position, buffer, size);
        position += size;
        return size;
    }
    tjs_uint64 GetSize() override { return data.size(); }
    void SetEndOfStorage() override { data.resize(position); }
};

class DumpOutput final : public iTJSConsoleOutput {
public:
    std::basic_string<tjs_char> text{u"\ufeff"};
    void ExceptionPrint(const tjs_char* message) override { Print(message); }
    void Print(const tjs_char* message) override {
        const auto length = TJS_strlen(message);
        if(length > 8 * 1024 * 1024 - 2 || text.size() > 8 * 1024 * 1024 - 2 - length)
            TJS_eTJSError(u"Script dump exceeds 16 MiB");
        text.append(message, length);
        text.append(u"\r\n");
        if(emscripten_get_now() >= deadline) {
            if(yield_host(4)) throw krkr::ExecutionCancelled{};
            deadline = emscripten_get_now() + 8;
        }
    }
};
class ConsoleScope {
    tTJS* engine;
    iTJSConsoleOutput* previous;
public:
    ConsoleScope(tTJS* engine, iTJSConsoleOutput* output) : engine(engine), previous(engine->GetConsoleOutput()) { engine->SetConsoleOutput(output); }
    ~ConsoleScope() { engine->SetConsoleOutput(previous); }
};

void loadBinary(Vm* vm, const tjs_uint8* bytes, std::size_t length,
    tTJSVariant* result, iTJSDispatch2* context, const tjs_char* name) {
    if(length > 64u * 1024 * 1024) TJS_eTJSError(TJSReadError);
    if(length >= tTJSBinarySerializer::HEADER_LENGTH && tTJSBinarySerializer::IsBinary(bytes)) {
        tTJSBinarySerializer reader;
        std::unique_ptr<tTJSVariant> value(reader.Read(bytes + 8, length - 8));
        if(result) *result = *value;
    } else vm->engine->LoadByteCode(bytes, length, result, context, name);
}

void resolveReply(Vm* vm, Reply& reply, tTJSVariant* result) {
    throwReplyError(reply);
    if(reply.kind == 2 || reply.kind == 7 || reply.kind == 9) {
        krkr::ExecutionFrame delegation(2);
        if(reply.args.size() > Reply::maxArguments) throw krkr::ExecutionLimitError(u"VM call exceeds 1000000 arguments");
        krkr::TemporaryMemory memory;
        memory.reserve(reply.args.size(), sizeof(tTJSVariant*));
        auto closure = reply.value.AsObjectClosureNoAddRef();
        std::vector<tTJSVariant*> args;
        args.reserve(reply.args.size());
        for(auto& arg : reply.args) args.push_back(&arg);
        auto status = closure.FuncCall(0, reply.name.GetLen() ? reply.name.c_str() : nullptr, nullptr, reply.kind == 7 ? nullptr : result,
            args.size(), args.data(), reply.name.GetLen() ? closure.Object : nullptr);
        if(reply.kind == 7) { if(result) *result = static_cast<tjs_int>(status); }
        else if(TJS_FAILED(status)) {
            if(reply.kind != 9) TJSThrowFrom_tjs_error(status, reply.name.GetLen() ? reply.name.c_str() : nullptr);
            if(result) result->Clear();
        }
    } else if(reply.kind == 3) {
        krkr::ExecutionFrame delegation(2);
        auto context = reply.context.Type() == tvtObject ? reply.context.AsObjectNoAddRef() : nullptr;
        if(reply.expression) vm->engine->EvalExpression(ttstr(reply.value), result, context, &reply.name, reply.line);
        else vm->engine->ExecScript(ttstr(reply.value), result, context, &reply.name, reply.line);
    } else if(reply.kind == 4) {
        krkr::ExecutionFrame delegation(2);
        auto* bytes = reply.value.AsOctetNoAddRef();
        loadBinary(vm, bytes ? bytes->GetData() : nullptr, bytes ? bytes->GetLength() : 0, result,
            reply.context.Type() == tvtObject ? reply.context.AsObjectNoAddRef() : nullptr, reply.name.c_str());
    } else if(reply.kind == 8) {
        // The original dump uses its own file sink, not log observers. Collect
        // under a scoped sink so no callback mutates ScriptBlocks mid-iteration.
        DumpOutput output;
        { ConsoleScope scope(vm->engine, &output); vm->engine->Dump(); }
        if(result) *result = tTJSVariant(reinterpret_cast<const tjs_uint8*>(output.text.data()), output.text.size() * sizeof(tjs_char));
    } else if(result) *result = reply.value;
}

#include "action-events.inc"

// WindowIntf.cpp retains entire closures. A method bound to two different
// receivers occupies two slots. NativeStateValue keeps self-references
// reachable by the terminal cycle breaker, even after the last handle dies.
class WindowObjects {
    Vm* vm;
    std::list<NativeStateValue> entries;
    bool locked = false;
public:
    explicit WindowObjects(Vm* vm) : vm(vm) {}
    void change(const tTJSVariant& value, bool add) {
        // The interface converts the closure even while the vector is locked.
        const auto target = value.AsObjectClosureNoAddRef();
        if(locked) return;
        auto found = std::find_if(entries.begin(), entries.end(), [&](const NativeStateValue& entry) {
            return entry.value.AsObjectClosureNoAddRef() == target;
        });
        if(add && found == entries.end()) {
            entries.emplace_back(vm);
            entries.back().value = value;
        } else if(!add && found != entries.end()) {
            // A last-reference release can run a finalizer that edits this list.
            tTJSVariant retained(found->value);
            entries.erase(found);
        }
    }
    tjs_error snapshot(tTJSVariant* result) const {
        if(!result) return TJS_S_OK;
        krkr::NativeOwner<iTJSDispatch2> copy(TJSCreateArrayObject());
        tjs_int index = 0;
        for(const auto& entry : entries) {
            const auto status = copy->PropSetByNum(TJS_MEMBERENSURE | TJS_IGNOREPROP, index++,
                &entry.value, copy.get());
            if(TJS_FAILED(status)) return status;
        }
        *result = tTJSVariant(copy.get(), copy.get());
        return TJS_S_OK;
    }
    void invalidate() {
        if(locked) return;
        locked = true;
        while(!entries.empty()) {
            krkr_vm_check_cancellation();
            // Unlink before dropping the final reference. Both Invalidate and
            // releasing a bound context can re-enter the Window from script.
            tTJSVariant retained(entries.front().value);
            entries.pop_front();
            try {
                retained.AsObjectClosureNoAddRef().Invalidate(0, nullptr, nullptr, nullptr);
                retained.Clear();
            } catch(const eTJSError& error) {
                tTJSVariant message(error.GetMessage());
                // A failed explicit invalidation may leave the last reference
                // here. A second finalizer failure on release must not escape
                // a noexcept destructor and surface under the next entry.
                try { retained.Clear(); } catch(const eTJSError&) {}
                tTJSVariant* args[] = { &message };
                nativeBindingRequest(vm, u"Debug.message", 1, args);
            }
        }
    }
};

unsigned nativeLifetimeCount = 0;
// Native instances execute before custom-object member deletion, unlike weak
// observers. This is the boundary needed by Window/Layer resource invalidation.
class HostLifetime final : public tTJSNativeInstance {
    Vm* vm;
    tTJSCustomObject* owner; // owning custom object contains this native instance
    ttstr operation;
    unsigned identifier;
    tTJSVariant state;
    std::unique_ptr<WindowObjects> registered;
    bool running = false, completed = false;
public:
    HostLifetime(Vm* vm, tTJSCustomObject* owner, const ttstr& operation, unsigned identifier, const tTJSVariant& state)
        : vm(vm), owner(owner), operation(operation), identifier(identifier), state(state) {
        if(operation == u"Window.invalidate") registered = std::make_unique<WindowObjects>(vm);
        if(state.Type() != tvtVoid) vm->nativeStates.insert(&this->state);
        ++nativeLifetimeCount;
    }
    // The variant destructor defers cleanup exceptions. Calling Clear directly
    // from this noexcept destructor would terminate on a failing finalizer.
    ~HostLifetime() override { vm->nativeStates.erase(&state); --nativeLifetimeCount; }
    double Identifier(Vm* context) const { return vm == context ? static_cast<double>(identifier) : -1; }
    WindowObjects* Registered(Vm* context, bool cleanup) const {
        if(vm != context || completed || (cleanup && !running)) return nullptr;
        return registered.get();
    }
    void Invalidate() override {
        if(completed || running || shuttingDown) return;
        running = true;
        struct RunningScope { bool& value; ~RunningScope() { value = false; } } scope{running};
        tTJSVariant values[] = { tTJSVariant(static_cast<tjs_int64>(identifier)), tTJSVariant(owner, owner) };
        tTJSVariant* args[] = { &values[0], &values[1] };
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation.c_str(), operation.GetLen(), 2, args));
        if(!reply) TJS_eTJSError(u"Native lifetime returned no response");
        resolveReply(vm, *reply, nullptr);
        registered.reset();
        state.Clear();
        vm->nativeStates.erase(&state);
        completed = true;
    }
};

static WindowObjects* windowObjects(Vm* vm, iTJSDispatch2* receiver, bool cleanup = false) {
    auto* owner = dynamic_cast<tTJSCustomObject*>(receiver);
    if(!owner || !owner->IsLifetimeValid()) return nullptr;
    const auto id = TJSFindNativeClassID(u"krkr2-web.HostLifetime.Window.invalidate");
    iTJSNativeInstance* slot = nullptr;
    if(id < 0 || TJS_FAILED(owner->tTJSCustomObject::NativeInstanceSupport(TJS_NIS_GETINSTANCE, id, &slot)))
        return nullptr;
    const auto* lifetime = dynamic_cast<HostLifetime*>(slot);
    return lifetime ? lifetime->Registered(vm, cleanup) : nullptr;
}

class WindowRegistrationMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    bool add;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    WindowRegistrationMethod(Vm* vm, bool add) : tTJSNativeClassMethod(noOp), vm(vm), add(add) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        auto* objects = windowObjects(vm, context);
        if(!objects) return TJS_E_NATIVECLASSCRASH;
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        objects->change(*args[0], add);
        return TJS_S_OK;
    }
};

// Return the original closure, including its binding. No host handle is
// allocated. Assigning the result can itself retire the previous value.
bool readObservedOwner(Vm* vm, unsigned token, tTJSVariant* result) {
    const auto found = vm->owners.find(token);
    if(shuttingDown || found == vm->owners.end()) return false;
    auto* owner = found->second->owner;
    if(!owner || !owner->IsLifetimeValid()) return false;
    if(result) *result = tTJSVariant(owner, found->second->boundContext ? owner : nullptr);
    return true;
}

EM_JS(unsigned, dispatch_state, (Vm* vm, int kind, int id), {
    const read = Module['immediateState'];
    if (!read) return 0;
    try {
        const token = read(vm, kind, id);
        return Number.isInteger(token) && token > 0 && token <= 0xffffffff ? token : 0;
    } catch (_) { return 0; }
});

// Look up the native slot directly, including on a borrowed Font method.
// A rebound receiver must retain ordinary host dispatch and error ordering.
int immediateFontId(Vm* vm, tTJSVariant& receiver) {
    if(receiver.Type() != tvtObject) return 0;
    const auto closure = receiver.AsObjectClosureNoAddRef();
    if(closure.ObjThis && closure.ObjThis != closure.Object) return 0;
    auto* object = dynamic_cast<tTJSCustomObject*>(closure.Object);
    if(!object || !object->IsLifetimeValid()) return 0;
    const auto classId = TJSFindNativeClassID(u"krkr2-web.HostLifetime.Font.invalidate");
    iTJSNativeInstance* instance = nullptr;
    if(classId < 0 || TJS_FAILED(object->tTJSCustomObject::NativeInstanceSupport(
        TJS_NIS_GETINSTANCE, classId, &instance))) return 0;
    const auto* font = dynamic_cast<HostLifetime*>(instance);
    if(!font) return 0;
    const auto id = font->Identifier(vm);
    return id > 0 && id <= 0x7fffffff ? static_cast<int>(id) : 0;
}
bool immediateWidth(Vm* vm, tTJSVariant** args, tTJSVariant* result);
bool immediateText(Vm* vm, tTJSVariant** args);
bool immediateState(Vm* vm, const ttstr& name, tTJSVariant& receiver, tTJSVariant* result) {
    int kind, id;
    if(name == u"Layer.state") {
        if(receiver.Type() != tvtInteger) return false;
        const auto layer = receiver.AsInteger();
        if(layer <= 0 || layer > 0x7fffffff) return false;
        kind = 1;
        id = static_cast<int>(layer);
    } else if(name == u"Font.state") {
        id = immediateFontId(vm, receiver);
        if(!id) return false;
        kind = 2;
    } else return false;
    if(!canReadImmediately(vm)) return false;
    const auto token = dispatch_state(vm, kind, id);
    if(!token) return false;
    krkr_vm_check_cancellation();
    return readObservedOwner(vm, token, result);
}

// Resolve the native slot on Object, even for a source closure with a
// different ObjThis. Closing owners fall through to ordinary dispatch.
enum class NativeLookup { LayerId, LayerState, WindowState, VideoId, KagState };
bool immediateNative(Vm* vm, tTJSVariant& value, tTJSVariant* result, NativeLookup lookup) {
    if(value.Type() != tvtObject || !canReadImmediately(vm)) return false;
    auto* owner = dynamic_cast<tTJSCustomObject*>(value.AsObjectNoAddRef());
    if(!owner || !owner->IsLifetimeValid()) return false;
    const tjs_char* name;
    int kind;
    switch(lookup) {
        case NativeLookup::LayerId:
        case NativeLookup::LayerState: name = u"krkr2-web.HostLifetime.Layer.invalidate"; kind = 1; break;
        case NativeLookup::WindowState: name = u"krkr2-web.HostLifetime.Window.invalidate"; kind = 3; break;
        case NativeLookup::VideoId: name = u"krkr2-web.HostLifetime.Video.invalidate"; kind = 4; break;
        case NativeLookup::KagState: name = u"krkr2-web.HostLifetime.KAG.invalidate"; kind = 5; break;
        default: return false;
    }
    const auto classId = TJSFindNativeClassID(name);
    iTJSNativeInstance* instance = nullptr;
    if(classId < 0 || TJS_FAILED(owner->tTJSCustomObject::NativeInstanceSupport(
        TJS_NIS_GETINSTANCE, classId, &instance))) return false;
    const auto* lifetime = dynamic_cast<HostLifetime*>(instance);
    if(!lifetime) return false;
    const auto id = lifetime->Identifier(vm);
    if(id <= 0 || id > 0x7fffffff) return false;
    const auto token = dispatch_state(vm, kind, static_cast<int>(id));
    if(!token) return false;
    krkr_vm_check_cancellation();
    if(lookup != NativeLookup::VideoId && lookup != NativeLookup::LayerId)
        return readObservedOwner(vm, token, result);
    if(result) *result = static_cast<tjs_int64>(id);
    return true;
}

class HostConsole final : public iTJSConsoleOutput {
    Vm* vm;
public:
    explicit HostConsole(Vm* vm) : vm(vm) {}
    void ExceptionPrint(const tjs_char* message) override { Print(message); }
    void Print(const tjs_char* message) override {
        if(shuttingDown) return;
        tTJSVariant value(message);
        tTJSVariant* args[] = {&value};
        const ttstr operation(u"Runtime.console");
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation.c_str(), operation.GetLen(), 1, args));
        if(!reply) TJS_eTJSError(u"Console returned no response");
        resolveReply(vm, *reply, nullptr);
    }
};

Vm* streamVm = nullptr; // A module is owned by one session/VM.
// The original application installs TJSGetRandomBits128 after creating TJS.
// Keep entropy synchronous: it must never enter a suspendable host import or
// execute script while RandomGenerator owns its unpublished native instance.
EM_JS(int, random_bits, (void* destination, unsigned length), {
    try {
        if (typeof Module['randomBits'] !== 'function') return 0;
        Module['randomBits'](destination, length);
        return 1;
    } catch (_) { return 0; }
});
void fillRandomBits128(void* destination) {
    if(!random_bits(destination, 16)) TJS_eTJSError(u"RandomGenerator entropy source failed");
}
std::unique_ptr<Reply> requestStorage(const tjs_char* operation, const ttstr& name, const ttstr& mode) {
    tTJSVariant values[] = { tTJSVariant(name), tTJSVariant(mode) };
    tTJSVariant* args[] = { &values[0], &values[1] };
    std::unique_ptr<Reply> reply(dispatch_host(streamVm, operation, TJS_strlen(operation), 2, args));
    if(!reply) TJS_eTJSError(u"No storage response");
    throwReplyError(*reply);
    return reply;
}
// Closing a native binary stream is a C++ destructor and cannot await or throw.
// Copy into the JS write queue before freeing native memory. That queue is
// applied before the next host operation and flushed before execute resolves.
EM_JS(void, queue_storage_write, (const tjs_char* name, unsigned nameLength, const tjs_char* mode, unsigned modeLength, const void* data, unsigned length, int text), {
    Module['queueWrite'](name, nameLength, mode, modeLength, data, length, text);
});
class HostTextRead final : public iTJSTextReadStream {
    ttstr content;
    unsigned position = 0;
public:
    explicit HostTextRead(const ttstr& name, const ttstr& mode) : content(requestStorage(u"Storage.readText", name, mode)->value) {}
    tjs_uint Read(ttstr& target, tjs_uint size) override {
        const auto count = std::min<unsigned>(size ? size : content.GetLen(), content.GetLen() - position);
        target = ttstr(content.c_str() + position, count);
        position += count;
        return count;
    }
    void Destruct() override { delete this; }
};
class HostTextWrite final : public iTJSTextWriteStream {
    ttstr name, mode, content;
public:
    HostTextWrite(const ttstr& name, const ttstr& mode) : name(name), mode(mode) {}
    void Write(const ttstr& value) override { content += value; }
    void Destruct() override {
        queue_storage_write(name.c_str(), name.GetLen(), mode.c_str(), mode.GetLen(), content.c_str(), content.GetLen() * 2, 1);
        delete this;
    }
};
class HostBinaryWrite final : public MemoryStream {
    ttstr name, mode;
public:
    HostBinaryWrite(const ttstr& name, const ttstr& mode) : name(name), mode(mode) {}
    ~HostBinaryWrite() override { queue_storage_write(name.c_str(), name.GetLen(), mode.c_str(), mode.GetLen(), data.data(), data.size(), 0); }
};
ttstr storageWriteTarget(const tjs_char* operation, const ttstr& name, const ttstr& mode) {
    const auto reply = requestStorage(operation, name, mode);
    if(reply->kind != 0 || reply->value.Type() != tvtString)
        TJS_eTJSError(u"Storage write preflight returned an invalid target");
    const ttstr target(reply->value);
    if(!target.GetLen()) TJS_eTJSError(u"Storage write preflight returned an invalid target");
    return target;
}
iTJSTextReadStream* createTextRead(const ttstr& name, const ttstr& mode) { return new HostTextRead(name, mode); }
iTJSTextWriteStream* createTextWrite(const ttstr& name, const ttstr& mode) {
    // Stream kind is selected by the native caller, not by characters in mode.
    // Bind the host-resolved target before constructing a stream whose close
    // queues data; later host calls must not resolve the request name again.
    const auto target = storageWriteTarget(u"Storage.validateTextWrite", name, mode);
    return new HostTextWrite(target, mode);
}
tTJSBinaryStream* createBinaryRead(const ttstr& name, const ttstr& mode) {
    auto result = requestStorage(u"Storage.readBinary", name, mode);
    auto bytes = result->value.AsOctetNoAddRef();
    auto stream = std::make_unique<MemoryStream>();
    if(bytes && bytes->GetLength()) stream->data.assign(bytes->GetData(), bytes->GetData() + bytes->GetLength());
    return stream.release();
}
tTJSBinaryStream* createBinaryWrite(const ttstr& name, const ttstr& mode) {
    // Destruction queues bytes without throwing; reject invalid targets while
    // still on the caller's suspendable, exception-capable script stack.
    const auto target = storageWriteTarget(u"Storage.validateWrite", name, mode);
    return new HostBinaryWrite(target, mode);
}

// Read an option on the caller's TJS stack, preserving its bound receiver.
// Layer reads its two common options directly. The individual transition
// providers instead turn failed property reads/conversions into unavailable options.
static tjs_error readTransitionOption(tTJSVariant& owner, const ttstr& key, tTJSVariant* result) {
    const bool common = key == u"selfupdate" || key == u"callback";
    const bool required = key == u"time" || key == u"rule";
    if(!common && !required && key != u"vague" && key != u"from" && key != u"stay")
        return TJS_E_MEMBERNOTFOUND;
    tTJSVariant value;
    try {
        const auto options = owner.AsObjectClosureNoAddRef();
        if(TJS_SUCCEEDED(options.PropGet(0, key.c_str(), nullptr, &value, nullptr)) && value.Type() != tvtVoid) {
            if(key == u"callback") {
                value.AsObjectClosureNoAddRef();
                if(result) *result = value;
            } else if(key == u"rule") {
                const ttstr text(value);
                if(result) *result = text;
            } else {
                const auto number = value.AsInteger();
                if(result) *result = key == u"selfupdate" ? static_cast<tjs_int64>(static_cast<tjs_int>(number) != 0) : number;
            }
            return TJS_S_OK;
        }
    } catch(const krkr::ExecutionLimitError&) {
        throw;
    } catch(const eTJS&) {
        if(common) throw;
        // Script errors in a provider's GetAsNumber/GetAsString return failure.
        // ExecutionCancelled is a silent exception, outside this catch.
    }
    if(required) TJS_eTJSError(krkr::formatTvpMessage(u"TVPSpecifyOption", &key, 1));
    if(result) result->Clear();
    return TJS_S_OK;
}

// KAGParser.cpp calls optional members directly on Owner. A missing method
// (including an unhandled "missing" hook) returns a dispatch status. A TJS
// exception from the game must still unwind the suspended parser operation.
static tjs_error kagCallback(tjs_int count, tTJSVariant** args, tTJSVariant* result) {
    if(count < 3) return TJS_E_BADPARAMCOUNT;
    const ttstr member(*args[2]);
    const bool load = member == u"onScenarioLoad";
    const bool route = member == u"onJump" || member == u"onCall" || member == u"onReturn";
    tjs_int arity;
    if(load || route || member == u"onScenarioLoaded") arity = 1;
    else if(member == u"onLabel") arity = 2;
    else if(member == u"onScript") arity = 3;
    else if(member == u"onAfterReturn") arity = 0;
    else return TJS_E_MEMBERNOTFOUND;
    if(count != arity + 3) return TJS_E_BADPARAMCOUNT;
    auto* owner = args[1]->AsObjectNoAddRef();
    if(!owner) return TJS_E_INVALIDOBJECT;
    krkr::ExecutionFrame delegation(2);
    tTJSVariant value;
    const auto status = owner->FuncCall(0, member.c_str(), nullptr, load || route ? &value : nullptr,
                                        arity, arity ? args + 3 : nullptr, owner);
    if(result) {
        if(route) *result = static_cast<tjs_int>(status != TJS_S_OK || value.operator bool());
        else if(load && status == TJS_S_OK && value.Type() == tvtString) *result = value;
        else result->Clear();
    }
    return TJS_S_OK;
}

// macroArgNames is optional Web metadata. Stock KAG does not read it, so a
// game property or missing-member handler of that name must never run.
struct KagOrderMember final : tTJSDispatch {
    tTJSVariant value;
    tjs_error FuncCall(tjs_uint32, const tjs_char*, tjs_uint32*, tTJSVariant* result,
                      tjs_int count, tTJSVariant** args, iTJSDispatch2*) override {
        const bool found = count == 3 && !(args[1]->AsInteger() & TJS_HIDDENMEMBER) &&
                           ttstr(*args[0]) == u"macroArgNames";
        if(found) value = *args[2];
        if(result) *result = static_cast<tjs_int>(!found);
        return TJS_S_OK;
    }
};

static tjs_error readKagArgumentOrder(const tTJSVariant& bookmark, tjs_int64 depth, tTJSVariant* result) {
    if(!result) return TJS_S_OK;
    result->Clear();
    if(depth <= 0 || depth > 4096 || bookmark.Type() != tvtObject) return TJS_S_OK;
    auto* dictionary = dynamic_cast<tTJSDictionaryObject*>(bookmark.AsObjectNoAddRef());
    if(!dictionary) return TJS_S_OK;
    KagOrderMember member;
    tTJSVariantClosure visit(&member, nullptr);
    if(TJS_FAILED(dictionary->tTJSCustomObject::EnumMembers(TJS_IGNOREPROP, &visit, dictionary)))
        return TJS_S_OK;
    const auto* rows = nativeArrayInstance(member.value);
    if(!rows || rows->Items.size() != static_cast<size_t>(depth)) return TJS_S_OK;

    // Copy before reading any saved argument. A later getter can edit the
    // bookmark. Never follow private references, even cycles in a nested row.
    krkr::NativeOwner<iTJSDispatch2> orders(TJSCreateArrayObject());
    constexpr auto flags = TJS_MEMBERENSURE | TJS_IGNOREPROP;
    size_t remaining = 100000;
    tjs_int index = 0;
    for(const auto& entry : rows->Items) {
        krkr_vm_check_cancellation();
        const auto* row = nativeArrayInstance(entry);
        tTJSVariant order;
        if(row && row->Items.size() <= remaining) {
            remaining -= row->Items.size();
            if(std::all_of(row->Items.begin(), row->Items.end(),
                           [](const tTJSVariant& item) { return item.Type() == tvtString; })) {
                krkr::NativeOwner<iTJSDispatch2> names(TJSCreateArrayObject());
                tjs_int position = 0;
                for(const auto& name : row->Items) {
                    if(!(position % 256)) krkr_vm_check_cancellation();
                    const auto status = names->PropSetByNum(flags, position++, &name, names.get());
                    if(TJS_FAILED(status)) return status;
                }
                order = tTJSVariant(names.get(), names.get());
            }
        }
        const auto status = orders->PropSetByNum(flags, index++, &order, orders.get());
        if(TJS_FAILED(status)) return status;
    }
    *result = tTJSVariant(orders.get(), orders.get());
    return TJS_S_OK;
}

// KAGParser::Restore reads a return frame through its original closure. It
// reuses a single variant across the thirteen PropGet calls in a frame.
// A missing Dictionary key writes void, whereas an absent class member or
// write-only property can leave the previous value in place. The conversions
// must also precede the next getter, which can reenter the running game.
static tjs_error readKagCallFrame(const tTJSVariant& source, tTJSVariant* result) {
    const auto frame = source.AsObjectClosureNoAddRef();
    if(!frame.Object) return TJS_E_INVALIDOBJECT;
    enum class Kind { Text, Integer, Boolean };
    static constexpr struct { const tjs_char* name; Kind kind; } fields[] = {
        {u"storage", Kind::Text}, {u"label", Kind::Text}, {u"offset", Kind::Integer},
        {u"orgLineStr", Kind::Text}, {u"lineBuffer", Kind::Text}, {u"pos", Kind::Integer},
        {u"lineBufferUsing", Kind::Boolean}, {u"macroArgStackBase", Kind::Integer},
        {u"macroArgStackDepth", Kind::Integer}, {u"ExcludeLevel", Kind::Integer},
        {u"IfLevel", Kind::Integer}, {u"ExcludeLevelStack", Kind::Text},
        {u"IfLevelExecutedStack", Kind::Text},
    };
    krkr::NativeOwner<iTJSDispatch2> output(TJSCreateDictionaryObject());
    tTJSVariant value;
    for(const auto& field : fields) {
        const auto status = frame.PropGet(0, field.name, nullptr, &value, nullptr);
        if(TJS_FAILED(status) && status != TJS_E_MEMBERNOTFOUND && status != TJS_E_ACCESSDENYED)
            return status;
        tTJSVariant converted;
        switch(field.kind) {
            case Kind::Text: converted = ttstr(value); break;
            case Kind::Integer: converted = static_cast<tjs_int>(value); break;
            // A mutable variant also converts to iTJSDispatch2*. That
            // non-const overload can win before the conversion to bool.
            // A stored lineBufferUsing is normally the integer 0 or 1.
            case Kind::Boolean: converted = static_cast<tjs_int>(value.operator bool()); break;
        }
        const auto written = output->PropSet(TJS_MEMBERENSURE | TJS_IGNOREPROP, field.name, nullptr,
                                             &converted, output.get());
        if(TJS_FAILED(written)) return written;
    }
    if(result) *result = tTJSVariant(output.get(), output.get());
    return TJS_S_OK;
}

// Extracted Window and Layer methods resolve the actual receiver. Public
// __windowId and __id members cannot supply a native slot.
static tjs_error receiverId(Vm* vm, iTJSDispatch2* context, const tjs_char* slot, tjs_int& id) {
    if(!context) return TJS_E_NATIVECLASSCRASH;
    if(shuttingDown) return TJS_E_INVALIDOBJECT;
    const auto* object = dynamic_cast<tTJSCustomObject*>(context);
    if(object && !object->IsLifetimeValid()) return TJS_E_INVALIDOBJECT;
    const auto classId = TJSFindNativeClassID(slot);
    iTJSNativeInstance* instance = nullptr;
    if(classId < 0 || TJS_FAILED(context->NativeInstanceSupport(TJS_NIS_GETINSTANCE, classId, &instance)))
        return TJS_E_NATIVECLASSCRASH;
    const auto* lifetime = dynamic_cast<HostLifetime*>(instance);
    const auto identifier = lifetime ? lifetime->Identifier(vm) : -1;
    if(identifier <= 0 || identifier > 0x7fffffff) return TJS_E_NATIVECLASSCRASH;
    id = static_cast<tjs_int>(identifier);
    return TJS_S_OK;
}

static tjs_error drawingLayerId(Vm* vm, iTJSDispatch2* context, tjs_int& id) {
    return receiverId(vm, context, u"krkr2-web.HostLifetime.Layer.invalidate", id);
}

// A cached draw bypasses dispatch_host. Yield only after immediateText has
// released the borrowed font fields, on the same time slice as a Layer set.
static void finishCachedDrawing() {
    krkr_vm_check_cancellation();
    if(emscripten_get_now() >= deadline) {
        if(yield_host(0)) throw krkr::ExecutionCancelled{};
        deadline = emscripten_get_now() + 8;
    }
}

#include "layer-drawing.inc"
#include "layer-transfers.inc"
#include "layer-input.inc"
#include "window-methods.inc"
#include "video-overlay.inc"

// LayerIntf.cpp checks the actual native instance and argument count even
// for a discarded read. Only a result-bearing read converts the coordinates.
struct PixelMethodPolicy {
    const tjs_char* name;
    const tjs_char* field;
    int plane;
    bool write;
};
constexpr PixelMethodPolicy pixelMethods[] = {
    {u"getMainPixel", u"main", 0, false}, {u"setMainPixel", u"main", 0, true},
    {u"getMaskPixel", u"mask", 1, false}, {u"setMaskPixel", u"mask", 1, true},
    {u"getProvincePixel", u"province", 2, false}, {u"setProvincePixel", u"province", 2, true},
};
class LayerPixelMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const PixelMethodPolicy& policy;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    LayerPixelMethod(Vm* vm, const PixelMethodPolicy& policy)
        : tTJSNativeClassMethod(noOp), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(result) result->Clear();
        tjs_int id;
        const auto status = drawingLayerId(vm, context, id);
        if(TJS_FAILED(status)) return status;
        if(count < (policy.write ? 3 : 2)) return TJS_E_BADPARAMCOUNT;
        if(!policy.write && !result) return TJS_S_OK;

        const auto x = static_cast<tjs_int>(args[0]->AsInteger());
        const auto y = static_cast<tjs_int>(args[1]->AsInteger());
        if(!policy.write && tryPixelRead(vm, static_cast<int>(id), x, y, policy.plane, result))
            return TJS_S_OK;
        // Keep the normal suspendable host boundary for mutations, missing
        // images, pending releases and any read declined by the direct path.
        tTJSVariant identifier(static_cast<tjs_int>(id)), left(x), top(y), field(policy.field), value;
        if(policy.write) value = static_cast<tjs_int>(args[2]->AsInteger());
        tTJSVariant* inputs[] = {&identifier, &left, &top, &field, &value};
        const auto* operation = policy.write ? u"Layer.pixelSet" : u"Layer.pixelGet";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), policy.write ? 5 : 4, inputs));
        if(!reply) TJS_eTJSError(u"Layer pixel host returned no response");
        resolveReply(vm, *reply, policy.write ? nullptr : result);
        return TJS_S_OK;
    }
};

#include "rect.inc"

// Inline [] and %[] in game code intentionally use the current global
// Array and Dictionary. Engine state and callbacks use the VM factories
// and copy the original variants, including their bound receivers.
static tjs_error builtinContainer(bool list, tjs_int limit, tjs_int count, tTJSVariant** args, tTJSVariant* result) {
    if(count > limit || (!list && (count & 1))) return TJS_E_BADPARAMCOUNT;
    krkr::NativeOwner<iTJSDispatch2> value(list ? TJSCreateArrayObject() : TJSCreateDictionaryObject());
    constexpr auto flags = TJS_MEMBERENSURE | TJS_IGNOREPROP;
    for(tjs_int i = 0; i < count; i += list ? 1 : 2) {
        tjs_error status;
        if(list) status = value->PropSetByNum(flags, i, args[i], value.get());
        else {
            if(args[i]->Type() != tvtString) return TJS_E_INVALIDPARAM;
            const ttstr key(*args[i]);
            status = value->PropSet(flags, key.c_str(), nullptr, args[i + 1], value.get());
        }
        if(TJS_FAILED(status)) return status;
    }
    if(result) *result = tTJSVariant(value.get(), value.get());
    return TJS_S_OK;
}

#include "layer-transitions.inc"

class HostFunction final : public tTJSDispatch {
    Vm* vm;
    // TVPCreateRectObject has a separate factory. Game code can replace
    // the global Rect class without changing the font's result type.
    krkr::NativeOwner<RectClass> glyphRects;
public:
    explicit HostFunction(Vm* vm) : vm(vm) {}
    tjs_error FuncCall(tjs_uint32, const tjs_char* member, tjs_uint32*, tTJSVariant* result,
                      tjs_int count, tTJSVariant** args, iTJSDispatch2*) override {
        if(member) return TJS_E_MEMBERNOTFOUND;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        ttstr name(*args[0]);
        if(name == u"KAG.packet" || name == u"KAG.items")
            return builtinContainer(name == u"KAG.items", 6, count - 1, args + 1, result);
        if(name == u"TVP.record" || name == u"TVP.array") {
            // An initial Layer font has eight fields. The internal arrays
            // start empty and are filled in registration or drawing order.
            const bool list = name == u"TVP.array";
            return builtinContainer(list, list ? 0 : 16, count - 1, args + 1, result);
        }
        if((name == u"Window.action" || name == u"Layer.action") && count == 3 &&
            args[1]->Type() == tvtObject && args[1]->AsObjectNoAddRef() &&
            args[2]->Type() == tvtObject && args[2]->AsObjectNoAddRef() && canReadImmediately(vm)) {
            // TVP_ACTION_INVOKE_END calls the member once. Looking it up
            // first with typeof can run a game getter twice. Keep the owner
            // alive across re-entry and preserve exceptions from the call.
            krkr::ExecutionFrame delegation(2);
            tTJSVariant owner(*args[1]), answer;
            const auto callback = owner.AsObjectClosureNoAddRef();
            const auto status = callback.FuncCall(0, u"action", nullptr, result ? &answer : nullptr,
                1, args + 2, callback.Object);
            if(result) {
                if(TJS_FAILED(status)) result->Clear();
                else *result = answer;
            }
            return TJS_S_OK;
        }
        if(name == u"Rect.class") {
            if(count != 1) return TJS_E_BADPARAMCOUNT;
            krkr::NativeOwner<RectClass> cls(new RectClass());
            if(result) *result = tTJSVariant(cls.get());
            return TJS_S_OK;
        }
        if(name == u"Rect.fromBounds") {
            if(count != 5) return TJS_E_BADPARAMCOUNT;
            if(!result) return TJS_S_OK;
            if(!glyphRects) glyphRects.reset(new RectClass());
            iTJSDispatch2* rect = nullptr;
            const auto status = glyphRects->CreateNew(0, nullptr, nullptr, &rect, 4, args + 1, glyphRects.get());
            krkr::NativeOwner<iTJSDispatch2> owner(rect);
            if(TJS_FAILED(status)) return status;
            *result = tTJSVariant(rect, rect);
            return TJS_S_OK;
        }
        if(name == u"Window.registrationMethod") {
            if(count != 2) return TJS_E_BADPARAMCOUNT;
            const ttstr key(*args[1]);
            if(key != u"add" && key != u"remove") return TJS_E_MEMBERNOTFOUND;
            if(result) {
                krkr::NativeOwner<WindowRegistrationMethod> method(new WindowRegistrationMethod(vm, key == u"add"));
                *result = tTJSVariant(method.get());
            }
            return TJS_S_OK;
        }
        if(name == u"Window.registered" || name == u"Window.releaseRegistered") {
            if(count != 2) return TJS_E_BADPARAMCOUNT;
            const bool cleanup = name == u"Window.releaseRegistered";
            auto* objects = windowObjects(vm, args[1]->AsObjectNoAddRef(), cleanup);
            if(!objects) return TJS_E_NATIVECLASSCRASH;
            if(!cleanup) return objects->snapshot(result);
            objects->invalidate();
            if(result) result->Clear();
            return TJS_S_OK;
        }
        if(name == u"Window.method" || name == u"Layer.drawingMethod" || name == u"Layer.transferMethod" ||
           name == u"Layer.inputMethod" || name == u"Layer.transitionMethod") {
            if(count != 2) return TJS_E_BADPARAMCOUNT;
            const ttstr key(*args[1]);
            if(name == u"Window.method")
                return makeInputMethod<WindowMethod>(vm, key, result, windowMethods);
            if(name == u"Layer.transitionMethod")
                return makeReceiverMethod<LayerTransitionMethod>(vm, key, result, layerTransitionMethods);
            if(name == u"Layer.inputMethod")
                return makeInputMethod<LayerInputMethod>(vm, key, result, layerInputMethods);
            return name == u"Layer.drawingMethod"
                ? makeReceiverMethod<LayerDrawingMethod>(vm, key, result, layerDrawingMethods)
                : makeReceiverMethod<LayerTransferMethod>(vm, key, result, layerTransferMethods);
        }
        if(name == u"Layer.pixelMethod") {
            if(count != 2) return TJS_E_BADPARAMCOUNT;
            const ttstr key(*args[1]);
            for(const auto& policy : pixelMethods) {
                if(key != policy.name) continue;
                if(result) {
                    krkr::NativeOwner<LayerPixelMethod> method(new LayerPixelMethod(vm, policy));
                    *result = tTJSVariant(method.get());
                }
                return TJS_S_OK;
            }
            return TJS_E_MEMBERNOTFOUND;
        }
        if(count == 2 && (name == u"Layer.identity" || name == u"Layer.source")) {
            if(name == u"Layer.source") args[1]->AsObjectClosureNoAddRef();
            if(immediateNative(vm, *args[1], result, NativeLookup::LayerId)) return TJS_S_OK;
        }
        // Read receiver state in one pass without reading a script-owned id.
        if(count == 2 && name == u"Layer.state" && args[1]->Type() == tvtObject &&
            immediateNative(vm, *args[1], result, NativeLookup::LayerState)) return TJS_S_OK;
        if(count == 2 && name == u"Window.state" &&
            immediateNative(vm, *args[1], result, NativeLookup::WindowState)) return TJS_S_OK;
        if(count == 2 && name == u"Video.identity" &&
            immediateNative(vm, *args[1], result, NativeLookup::VideoId)) return TJS_S_OK;
        if(count == 2 && name == u"KAG.state" &&
            immediateNative(vm, *args[1], result, NativeLookup::KagState)) return TJS_S_OK;
        if(count == 2 && immediateState(vm, name, *args[1], result)) return TJS_S_OK;
        if(count == 2 && name == u"Checkpoint.enter" && emptyCheckpoint(vm, name, *args[1], result))
            return TJS_S_OK;
        if(count == 3 && immediateInteger(vm, name, *args[1], *args[2], result)) return TJS_S_OK;
        if(count == 4 && name == u"Events.set" && repeatedTimerZero(vm, args)) {
            if(result) result->Clear();
            return TJS_S_OK;
        }
        if(count == 5 && name == u"Layer.pixelGet" && immediatePixel(vm, args, result)) return TJS_S_OK;
        if(count == 5 && name == u"Font.width" && immediateWidth(vm, args, result)) return TJS_S_OK;
        if((count == 4 && name == u"Layer.set" && immediateLayerSet(vm, args)) ||
           (count == 14 && name == u"Layer.text" && immediateText(vm, args + 1))) {
            finishCachedDrawing();
            if(result) result->Clear();
            return TJS_S_OK;
        }
        if(name == u"KAG.callback") return kagCallback(count, args, result);
        if(name == u"KAG.publishOrder") {
            if(count != 4) return TJS_E_BADPARAMCOUNT;
            auto* tag = dynamic_cast<tTJSDictionaryObject*>(args[2]->AsObjectNoAddRef());
            if(!tag || !dynamic_cast<tTJSArrayObject*>(args[3]->AsObjectNoAddRef()))
                return TJS_E_INVALIDTYPE;
            // Keep the Web attribute order available to direct readers while
            // Dictionary.assign, Array.assign and saveStruct see game fields.
            // A later script PropSet removes the hidden flag as usual.
            const auto status = tag->PropSet(TJS_MEMBERENSURE | TJS_IGNOREPROP | TJS_HIDDENMEMBER,
                u"taglist", nullptr, args[3], tag);
            if(TJS_SUCCEEDED(status) && result) *result = static_cast<tjs_int>(1);
            return status;
        }
        if(name == u"KAG.hasLineFields") {
            if(count != 3) return TJS_E_BADPARAMCOUNT;
            auto* tag = dynamic_cast<tTJSDictionaryObject*>(args[2]->AsObjectNoAddRef());
            if(!tag) return TJS_E_INVALIDTYPE;
            // DicClear precedes the line scan. A script can install a
            // property named count, or leave private/cyclic data in the
            // Dictionary. Only test whether an eventual snapshot is needed.
            tjs_int fields = 0;
            const auto status = tag->tTJSCustomObject::GetCount(&fields, nullptr, nullptr, tag);
            if(TJS_SUCCEEDED(status) && result) *result = static_cast<tjs_int>(fields != 0);
            return status;
        }
        if(name == u"KAG.releaseParam") {
            if(count != 4) return TJS_E_BADPARAMCOUNT;
            auto* pool = dynamic_cast<tTJSArrayObject*>(args[2]->AsObjectNoAddRef());
            if(!pool) return TJS_E_INVALIDTYPE;
            const auto index = args[3]->AsInteger();
            if(index < 0 || index >= 4096) return TJS_E_INVALIDPARAM;
            // Reading a slot in TJS can pin it in a temporary register.
            // Finish the array write before releasing the last reference:
            // a game finalizer may reenter the parser and change the pool.
            constexpr auto flags = TJS_MEMBERMUSTEXIST | TJS_IGNOREPROP;
            tTJSVariant retired, empty;
            const auto slot = static_cast<tjs_int>(index);
            auto status = pool->PropGetByNum(flags, slot, &retired, pool);
            if(TJS_FAILED(status)) return status;
            status = pool->PropSetByNum(flags, slot, &empty, pool);
            if(TJS_FAILED(status)) return status;
            retired.Clear();
            if(result) *result = static_cast<tjs_int>(1);
            return TJS_S_OK;
        }
        if(name == u"KAG.readField") {
            if(count != 4) return TJS_E_BADPARAMCOUNT;
            auto* dictionary = dynamic_cast<tTJSDictionaryObject*>(args[1]->AsObjectNoAddRef());
            if(!dictionary) return TJS_E_INVALIDTYPE;
            const ttstr key(*args[2]);
            // KAGParser.cpp uses PropGet(0) with an existing variant. Missing
            // keys clear it, a setter-only property leaves it untouched, and
            // an exception inside an actual getter must reach the caller.
            tTJSVariant value(*args[3]);
            dictionary->PropGet(0, key.c_str(), nullptr, &value, dictionary);
            if(result) *result = value;
            return TJS_S_OK;
        }
        if(name == u"KAG.evaluate") {
            if(count != 3) return TJS_E_BADPARAMCOUNT;
            krkr::ExecutionFrame delegation(2);
            const ttstr source(*args[1]);
            const bool condition = args[2]->operator bool();
            tTJSVariant value;
            {
                // ScriptMgnIntf.cpp TVPExecuteExpression uses an anonymous
                // global expression and suppresses only its VM diagnostics.
                ConsoleScope quiet(vm->engine, nullptr);
                vm->engine->EvalExpression(source, &value);
            }
            if(condition) value = static_cast<tjs_int>(value.operator bool());
            else if(value.Type() != tvtVoid) value.ToString();
            if(result) *result = value;
            return TJS_S_OK;
        }
        if(name == u"KAG.argumentOrder") {
            if(count != 4) return TJS_E_BADPARAMCOUNT;
            return readKagArgumentOrder(*args[2], args[3]->AsInteger(), result);
        }
        if(name == u"KAG.readCallFrame") {
            if(count != 2) return TJS_E_BADPARAMCOUNT;
            return readKagCallFrame(*args[1], result);
        }
        if(name == u"KAG.readBookmarkCount" || name == u"KAG.readBookmarkItem") {
            const bool item = name == u"KAG.readBookmarkItem";
            if(count != (item ? 4 : 2)) return TJS_E_BADPARAMCOUNT;
            const auto rows = args[1]->AsObjectClosureNoAddRef();
            if(!rows.Object) return TJS_E_INVALIDOBJECT;
            // Restore uses one variant from the count through the last
            // subscript, separate from the fields of each caller. A failed
            // lookup can leave it untouched. A Dictionary hole writes void.
            tTJSVariant value;
            tjs_error status;
            if(item) {
                const auto index = args[2]->AsInteger();
                if(index < 0 || index >= 4096) return TJS_E_INVALIDPARAM;
                value = *args[3];
                status = rows.PropGetByNum(0, static_cast<tjs_int>(index), &value, nullptr);
            } else {
                status = rows.PropGet(0, u"count", nullptr, &value, nullptr);
            }
            if(TJS_FAILED(status) && status != TJS_E_MEMBERNOTFOUND && status != TJS_E_ACCESSDENYED)
                return status;
            if(result) *result = value;
            return TJS_S_OK;
        }
        if(name == u"KAG.readBookmarkField") {
            if(count != 3) return TJS_E_BADPARAMCOUNT;
            auto* bookmark = args[1]->AsObjectNoAddRef();
            if(!bookmark) return TJS_E_INVALIDOBJECT;
            const ttstr key(*args[2]);
            if(key != u"macros" && key != u"macroArgs" && key != u"macroArgStackDepth" &&
               key != u"callStack" && key != u"storageName" && key != u"storageShortName" &&
               key != u"curLabel" && key != u"ExcludeLevel" && key != u"IfLevel" &&
               key != u"ExcludeLevelStack" && key != u"IfLevelExecutedStack" && key != u"macroArgStackBase")
                return TJS_E_MEMBERNOTFOUND;
            // KAGParser.cpp:728-906 starts every optional top-level read with
            // a void variant. Missing or write-only fields leave it untouched.
            // A getter can reenter the parser or throw on this same TJS stack.
            tTJSVariant value;
            bookmark->PropGet(0, key.c_str(), nullptr, &value, bookmark);
            // Only parser control fields use native tjs_int. Story flags
            // inside the actual parameter dictionaries stay 64-bit.
            if(value.Type() != tvtVoid && (key == u"macroArgStackDepth" || key == u"macroArgStackBase" ||
               key == u"ExcludeLevel" || key == u"IfLevel"))
                value = static_cast<tjs_int>(value);
            if(result) *result = value;
            return TJS_S_OK;
        }
        if(name == u"KAG.writeTagProperty" || name == u"KAG.readMacroProperty") {
            const bool readMacro = name == u"KAG.readMacroProperty";
            if(count != (readMacro ? 4 : 5)) return TJS_E_BADPARAMCOUNT;
            if(result) *result = static_cast<tjs_int>(0);
            // Only dispatch the default member of a property already in the
            // tag or macro dictionary. No raw writes or member names cross.
            if(args[2]->Type() != tvtObject) return TJS_S_OK;
            const auto property = args[2]->AsObjectClosureNoAddRef();
            auto* code = dynamic_cast<tTJSInterCodeContext*>(property.Object);
            if(!code || !code->IsLifetimeValid() || code->GetContextType() != ctProperty)
                return TJS_S_OK;
            auto* dictionary = dynamic_cast<tTJSDictionaryObject*>(args[count - 1]->AsObjectNoAddRef());
            if(!dictionary) return TJS_E_INVALIDTYPE;
            if(readMacro) {
                // KAGParser.cpp:1695 treats a failed PropGet (e.g. a
                // setter-only macro) as no expansion. A thrown getter still
                // aborts parsing. Convert only a successfully returned body.
                tTJSVariant body;
                const auto status = property.PropGet(0, nullptr, nullptr, &body, dictionary);
                if(result) {
                    if(TJS_SUCCEEDED(status) && body.Type() != tvtVoid) *result = ttstr(body);
                    else result->Clear();
                }
                return TJS_S_OK;
            }
            // Stock KAG ignores a negative PropSet status (e.g. a getter-only
            // property). An exception raised inside a setter still propagates.
            property.PropSet(0, nullptr, nullptr, args[3], dictionary);
            if(result) *result = static_cast<tjs_int>(1);
            return TJS_S_OK;
        }
        // VideoOvlIntf converts Window and Layer arguments to closures before
        // checking their native instances. Keep the exact TJS type and the
        // current conversion-error holder, including for an explicit void.
        if(count == 3 && (name == u"Video.create" || name == u"Video.mixingLayer"))
            args[2]->AsObjectClosureNoAddRef();
        if(count == 4 && name == u"Video.layer") args[3]->AsObjectClosureNoAddRef();
        if(count == 2 && name == u"Window.identity") args[1]->AsObjectClosureNoAddRef();
        if(count == 3 && name == u"Font.bind") args[2]->AsObjectNoAddRef();
        if(name == u"Transition.closure") {
            if(count != 2) return TJS_E_BADPARAMCOUNT;
            args[1]->AsObjectClosureNoAddRef();
            if(result) *result = *args[1];
            return TJS_S_OK;
        }
        if(name == u"Transition.option") {
            if(count != 3) return TJS_E_BADPARAMCOUNT;
            return readTransitionOption(*args[1], ttstr(*args[2]), result);
        }
        if(name == u"Transition.clockValue") {
            if(count != 2) return TJS_E_BADPARAMCOUNT;
            tTJSVariant tick;
            // GetTransTick ignores a dispatch failure. A real exception from
            // the callback still propagates, and an untouched void tick is 0.
            args[1]->AsObjectClosureNoAddRef().FuncCall(0, nullptr, nullptr, &tick, 0, nullptr, nullptr);
            const auto number = tick.AsInteger();
            if(result) *result = number;
            return TJS_S_OK;
        }
        if(name == u"Window.postInputNative") {
            if(count < 3) return TJS_E_BADPARAMCOUNT;
            return postWindowInput(vm, *args[1], count - 2, args + 2, result);
        }
        std::unique_ptr<Reply> reply(dispatch_host(vm, name.c_str(), name.GetLen(), count - 1, args + 1));
        if(!reply) TJS_eTJSError(u"Host returned no response");
        resolveReply(vm, *reply, result);
        return TJS_S_OK;
    }
};

// A narrow native dispatch object for indexed host properties (e.g. WaveFlags).
// Property reads/writes execute on the same suspendable native stack as __host.
class HostProxy final : public tTJSDispatch {
    Vm* vm;
    ttstr prefix, className;
    tjs_int id;
    bool valid = true;
    static void OwnerInvalidated(void* context) noexcept {
        static_cast<HostProxy*>(context)->valid = false;
    }
    tTJSObjectObserver ownerObserver;
    tjs_error dispatch(const tjs_char* operation, const tjs_char* member, tTJSVariant* result, tjs_int count, tTJSVariant** params) {
        if(!valid || shuttingDown) return TJS_E_INVALIDOBJECT;
        // A dispatch object is not a default property. TJSDefaultPropGet must
        // return this object itself when it probes a stored proxy with null.
        if(!member) return TJS_E_INVALIDTYPE;
        ttstr name = prefix + operation;
        tTJSVariant identifier(id), key(member);
        std::vector<tTJSVariant*> args{&identifier, &key};
        for(int i=0;i<count;i++) args.push_back(params[i]);
        std::unique_ptr<Reply> reply(dispatch_host(vm, name.c_str(), name.GetLen(), args.size(), args.data()));
        if(!reply) TJS_eTJSError(u"Host proxy returned no response");
        resolveReply(vm, *reply, result);
        return TJS_S_OK;
    }
public:
    HostProxy(Vm* vm, const tjs_char* prefix, int id, const tjs_char* className) : vm(vm),prefix(prefix),className(className),id(id),ownerObserver(OwnerInvalidated,this) {}
    bool BindOwner(tTJSCustomObject* owner) noexcept { return valid && ownerObserver.Attach(owner); }
    tjs_error PropGet(tjs_uint32, const tjs_char* member, tjs_uint32*, tTJSVariant* result, iTJSDispatch2*) override { return dispatch(u".get",member,result,0,nullptr); }
    tjs_error PropSet(tjs_uint32, const tjs_char* member, tjs_uint32*, const tTJSVariant* value, iTJSDispatch2*) override {
        if(!value) return TJS_E_FAIL;
        if(prefix == u"Sound.flags" && member) {
            if(!valid || shuttingDown) return TJS_E_INVALIDOBJECT;
            if(!TJS_strcmp(member, u"count")) return TJS_E_ACCESSDENYED;
            // WaveIntf converts to tjs_int only if a loop manager exists.
            // Plain integers need no extra host lookup, even before Open.
            if(value->Type() != tvtInteger) {
                tTJSVariant active;
                const auto status = dispatch(u".active", member, &active, 0, nullptr);
                if(TJS_FAILED(status) || !active.operator bool()) return status;
            }
            tTJSVariant converted(static_cast<tjs_int>(*value));
            tTJSVariant* input = &converted;
            return dispatch(u".set", member, nullptr, 1, &input);
        }
        auto* input = const_cast<tTJSVariant*>(value);
        return dispatch(u".set", member, nullptr, 1, &input);
    }
    tjs_error FuncCall(tjs_uint32, const tjs_char* member, tjs_uint32*, tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2*) override { return dispatch(u".call",member,result,count,args); }
    tjs_error Invalidate(tjs_uint32, const tjs_char* member, tjs_uint32*, iTJSDispatch2*) override { if(member)return TJS_E_MEMBERNOTFOUND;valid=false;ownerObserver.Detach();return TJS_S_TRUE; }
    tjs_error IsValid(tjs_uint32, const tjs_char* member, tjs_uint32*, iTJSDispatch2*) override { if(member)return TJS_E_MEMBERNOTFOUND;return valid?TJS_S_TRUE:TJS_S_FALSE; }
    tjs_error IsInstanceOf(tjs_uint32, const tjs_char*, tjs_uint32*, const tjs_char* name, iTJSDispatch2*) override { return className==ttstr(name)||ttstr(name)==u"Object"?TJS_S_TRUE:TJS_S_FALSE; }
};

// Class identity/construction and static-member copying are owned by TJS.
// Host member operations cross into the TypeScript engine.
class HostClass final : public tTJSNativeClass {
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
    bool system;
    bool storages;
public:
    explicit HostClass(const tjs_char* name, bool system = false, bool storages = false)
        : tTJSNativeClass(name), system(system), storages(storages) {
        SetClassID(TJSRegisterNativeClass(name));
        // The original Storages class only registers an empty finalizer; it
        // has no named constructor member even though System does.
        if(!storages) RegisterNCM(name, TJSCreateNativeClassConstructor(noOp), name, nitMethod);
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(noOp), name, nitMethod);
        if(system) {
            tTJSVariant empty(static_cast<iTJSDispatch2*>(nullptr), static_cast<iTJSDispatch2*>(nullptr));
            const tjs_char* callbacks[] = {u"exceptionHandler", u"onActivate", u"onDeactivate"};
            for(const auto* member : callbacks) {
                const auto status = PropSet(TJS_MEMBERENSURE, member, nullptr, &empty, this);
                if(TJS_FAILED(status)) TJSThrowFrom_tjs_error(status, member);
            }
        }
    }
    iTJSNativeInstance* CreateNativeInstance() override {
        // The System.System constructor itself is a no-op. The original class
        // rejects creation here, before that constructor can be called.
        if(system) TJS_eTJSError(u"Cannot create an instance of System");
        if(storages) TJS_eTJSError(u"Cannot create an instance of Storages");
        return tTJSNativeClass::CreateNativeInstance();
    }
};

struct StorageMethodPolicy {
    const tjs_char* name;
    const tjs_char* operation;
    bool mutates;
};
constexpr StorageMethodPolicy storageMethodPolicies[] = {
    {u"addAutoPath", u"Storages.addAutoPath", true},
    {u"removeAutoPath", u"Storages.removeAutoPath", true},
    {u"getFullPath", u"Storages.getFullPath", false},
    {u"getPlacedPath", u"Storages.getPlacedPath", false},
    {u"isExistentStorage", u"Storages.exists", false},
    {u"extractStorageExt", u"Storages.extractStorageExt", false},
    {u"extractStorageName", u"Storages.extractStorageName", false},
    {u"extractStoragePath", u"Storages.extractStoragePath", false},
    {u"chopStorageExt", u"Storages.chopStorageExt", false}
};
class StorageMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const StorageMethodPolicy& policy;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    StorageMethod(Vm* vm, const StorageMethodPolicy& policy)
        : tTJSNativeClassMethod(noOp), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        // Even when the caller discards the result, the original nine methods
        // convert the first argument with TJS's own string conversion. Extra
        // arguments were evaluated by TJS but are not converted or forwarded.
        const ttstr path = *args[0];
        if(!result && !policy.mutates) return TJS_S_OK;
        tTJSVariant converted(path);
        tTJSVariant* input = &converted;
        std::unique_ptr<Reply> reply(dispatch_host(vm, policy.operation,
            TJS_strlen(policy.operation), 1, &input));
        if(!reply) TJS_eTJSError(u"Storages host returned no response");
        // add/remove return void regardless of a host reply's payload, but
        // host exceptions must still propagate through the normal reply path.
        resolveReply(vm, *reply, policy.mutates ? nullptr : result);
        return TJS_S_OK;
    }
};

// Fixed MIDIImpl registers this as a normal outer method, without an instance
// cast. Class and instance calls share the same process-wide raw output API.
class MidiOutMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit MidiOutMethod(Vm* vm) : tTJSNativeClassMethod(noOp), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        krkr::ExecutionFrame delegation(2);
        auto* octet = args[0]->AsOctetNoAddRef();
        if(!octet || !octet->GetLength()) return TJS_S_OK;
        // Keep an owning native copy while the host may suspend; extra
        // arguments were evaluated by TJS but are neither converted nor sent.
        tTJSVariant operation(u"midiOut"), data(*args[0]);
        tTJSVariant* input[] = { &operation, &data };
        std::unique_ptr<Reply> reply(dispatch_host(vm, u"Sound.global", 12, 2, input));
        if(!reply) TJS_eTJSError(u"MIDI output host returned no response");
        resolveReply(vm, *reply, nullptr);
        return TJS_S_OK;
    }
};

// Win32 getLocalName, searchCD, readRegValue, getArgument and createAppLock check the argument count,
// then skip conversion and lookup when the caller discards the result.
class StringLookupMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const tjs_char* operation;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    StringLookupMethod(Vm* vm, const tjs_char* operation)
        : tTJSNativeClassMethod(noOp), vm(vm), operation(operation) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        if(!result) return TJS_S_OK;
        const ttstr name = *args[0];
        tTJSVariant value(name);
        tTJSVariant* input = &value;
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 1, &input));
        if(!reply) TJS_eTJSError(u"String lookup returned no host response");
        resolveReply(vm, *reply, result);
        return TJS_S_OK;
    }
};

// Unlike the path-only methods, selectFile always runs, even for a discarded
// result. Keep the original options object and every getter/conversion on this
// suspendable native stack; the host only sees copied primitive values.
class StorageSelectFile final : public tTJSNativeClassMethod {
    Vm* vm;
    static constexpr tjs_uint maxText = 256u * 1024;
    static constexpr tjs_uint maxField = 4096;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
    static void account(const ttstr& text, tjs_uint& total, tjs_uint limit = maxText) {
        const auto length = text.GetLen();
        if(length > limit || length > maxText - total)
            TJS_eTJSError(u"Storages.selectFile text budget exceeded");
        total += length;
    }
    ttstr path(const tTJSVariant& value, tjs_uint& total) {
        const ttstr converted(value);
        account(converted, total, maxField);
        if(converted.IsEmpty()) return converted;
        tTJSVariant input(converted), output;
        auto* argument = &input;
        constexpr auto operation = u"Storages.selectFilePath";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 1, &argument));
        if(!reply) TJS_eTJSError(u"Storages.selectFile path host returned no response");
        resolveReply(vm, *reply, &output);
        if(output.Type() != tvtString || ttstr(output).GetLen() > maxField)
            TJS_eTJSError(u"Storages.selectFile path host returned an invalid path");
        return ttstr(output);
    }
public:
    explicit StorageSelectFile(Vm* vm) : tTJSNativeClassMethod(noOp), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        const tTJSVariant owner(*args[0]);
        auto* options = owner.AsObjectNoAddRef();
        // The Win32 implementation dereferences null. Reject it deliberately
        // rather than reproducing a native crash in the Web runtime.
        if(!options) TJS_eTJSError(u"Storages.selectFile requires non-null options");
        // filterIndex, name, initialDir, title, save, defaultExt, filterProvided,
        // followed by the successfully read filter strings in index order.
        std::vector<tTJSVariant> values(7);
        values[0] = static_cast<tjs_int>(0);
        values[1] = ttstr(u"");
        values[2] = ttstr(u"");
        values[4] = static_cast<tjs_int>(0);
        values[6] = static_cast<tjs_int>(0);
        tjs_uint total = 0;
        tTJSVariant value;
        auto get = [&](const tjs_char* key) {
            return TJS_SUCCEEDED(options->PropGet(TJS_MEMBERMUSTEXIST, key, nullptr, &value, options));
        };
        auto appendFilter = [&](const tTJSVariant& item) {
            const ttstr text(item);
            account(text, total);
            values.emplace_back(text);
        };
        if(get(u"filter")) {
            values[6] = static_cast<tjs_int>(1);
            if(value.Type() != tvtObject) appendFilter(value);
            else {
                auto* array = value.AsObjectNoAddRef();
                if(!array) TJS_eTJSError(u"Storages.selectFile requires a non-null filter object");
                tTJSVariant item;
                tjs_int length = 0;
                if(TJS_SUCCEEDED(array->PropGet(TJS_MEMBERMUSTEXIST, u"count", nullptr, &item, array)))
                    length = static_cast<tjs_int>(item);
                // A fixed, explicit Web allocation/iteration budget. Negative
                // counts keep the original empty traversal behavior.
                if(length > 256) TJS_eTJSError(u"Storages.selectFile filter count exceeds 256");
                for(tjs_int index = 0; index < length; ++index)
                    if(TJS_SUCCEEDED(array->PropGetByNum(TJS_MEMBERMUSTEXIST, index, &item, array)))
                        appendFilter(item);
            }
        }
        if(get(u"filterIndex"))
            values[0] = static_cast<tjs_int64>(static_cast<tjs_uint32>(static_cast<tjs_int>(value)));
        if(get(u"name")) values[1] = path(value, total);
        if(get(u"initialDir")) values[2] = path(value, total);
        if(get(u"title")) {
            const ttstr text(value); account(text, total, maxField); values[3] = text;
        }
        if(get(u"save")) values[4] = static_cast<tjs_int>(value.operator bool());
        if(get(u"defaultExt")) {
            const ttstr text(value); account(text, total, maxField); values[5] = text;
        }
        // Reserve after the last getter, at VM scope so replacing the public
        // Storages class cannot reuse an in-flight modal request's identity.
        if(vm->nextStorageSelector > 9007199254740991ull)
            TJS_eTJSError(u"Storages.selectFile request identity exhausted");
        tTJSVariant identifier(static_cast<tjs_int64>(vm->nextStorageSelector++));
        std::vector<tTJSVariant*> inputs;
        inputs.reserve(values.size() + 1);
        inputs.push_back(&identifier);
        for(auto& input : values) inputs.push_back(&input);
        tTJSVariant response;
        bool abortAttempted = false;
        auto abort = [&] {
            if(abortAttempted) return;
            abortAttempted = true;
            auto* argument = &identifier;
            constexpr auto operation = u"Storages.selectFileAbort";
            std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 1, &argument));
            // No continuation may run here: this cleanup must still work when
            // entering the modal pump failed at the native frame-depth limit.
            if(!reply || reply->kind != 0 || reply->value.Type() != tvtVoid)
                TJS_eTJSError(u"Storages.selectFile abort host returned an invalid response");
        };
        {
            krkr::CleanupErrors cleanup;
            try {
                {
                    constexpr auto operation = u"Storages.selectFile";
                    std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), inputs.size(), inputs.data()));
                    if(!reply) TJS_eTJSError(u"Storages.selectFile host returned no response");
                    resolveReply(vm, *reply, &response);
                }
                cleanup.rethrow();
                // Normally Modal.end already released it. This exact-id,
                // idempotent operation also closes a continuation that never
                // entered its TJS body, before any successful option writeback.
                abort();
                cleanup.rethrow();
            } catch(...) {
                const auto primary = std::current_exception();
                cleanup.suppress();
                krkr::CleanupErrors secondary;
                secondary.suppress();
                try { abort(); } catch(...) {}
                std::rethrow_exception(primary);
            }
        }
        if(response.Type() == tvtVoid) {
            if(result) *result = static_cast<tjs_int>(0);
            return TJS_S_OK;
        }
        if(response.Type() != tvtString)
            TJS_eTJSError(u"Storages.selectFile host returned an invalid response");
        const ttstr encoded(response);
        const auto* text = encoded.c_str();
        const auto length = encoded.GetLen();
        tjs_uint offset = 0;
        tjs_uint64 index = 0;
        while(offset < length && text[offset] >= u'0' && text[offset] <= u'9') {
            if(offset >= 10) TJS_eTJSError(u"Storages.selectFile host returned an invalid filter index");
            index = index * 10 + (text[offset++] - u'0');
            if(index > 0xffffffffu) TJS_eTJSError(u"Storages.selectFile host returned an invalid filter index");
        }
        if(!offset || offset >= length || text[offset++] != u'\n' || offset == length || length - offset > maxField)
            TJS_eTJSError(u"Storages.selectFile host returned an invalid response");
        tTJSVariant selectedIndex(static_cast<tjs_int32>(static_cast<tjs_uint32>(index)));
        tTJSVariant selectedName(ttstr(text + offset, length - offset));
        // Preserve partial writeback: returned failure statuses are ignored,
        // while actual setter exceptions propagate and do not roll back index.
        options->PropSet(TJS_MEMBERENSURE, u"filterIndex", nullptr, &selectedIndex, options);
        options->PropSet(TJS_MEMBERENSURE, u"name", nullptr, &selectedName, options);
        if(result) *result = static_cast<tjs_int>(1);
        return TJS_S_OK;
    }
};

class FontDelegate {
    Vm* vm;
protected:
    tTJSVariant body;
    FontDelegate(Vm* vm, const tTJSVariant& body) : vm(vm), body(body) {
        // A bound script closure can retain global, which contains Font.
        // The existing terminal native-state drain severs this cycle on Stop.
        vm->nativeStates.insert(&this->body);
    }
    ~FontDelegate() { vm->nativeStates.erase(&body); }
    FontDelegate(const FontDelegate&) = delete;
    FontDelegate& operator=(const FontDelegate&) = delete;
};
// LayerIntf.cpp validates the Font receiver before arity. The six stock
// measurements and the glyph bounds extension can skip an unused result.
struct FontMethodPolicy {
    const tjs_char* name;
    tjs_int minimum;
    bool measurement;
};
constexpr FontMethodPolicy fontMethods[] = {
    {u"getTextWidth", 1, true}, {u"getTextHeight", 1, true},
    {u"getEscWidthX", 1, true}, {u"getEscWidthY", 1, true},
    {u"getEscHeightX", 1, true}, {u"getEscHeightY", 1, true},
    {u"getGlyphDrawRect", 1, true},
    {u"getList", 1, false}, {u"doUserSelect", 4, false},
    {u"mapPrerenderedFont", 1, false}, {u"unmapPrerenderedFont", 0, false},
};
class FontMethod final : public tTJSNativeClassMethod, private FontDelegate {
    Vm* vm;
    const FontMethodPolicy& policy;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    FontMethod(Vm* vm, const tTJSVariant& body, const FontMethodPolicy& policy)
        : tTJSNativeClassMethod(noOp), FontDelegate(vm, body), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        const auto* object = dynamic_cast<tTJSCustomObject*>(context);
        if(object && !object->IsLifetimeValid()) return TJS_E_INVALIDOBJECT;
        const auto classId = TJSFindNativeClassID(u"krkr2-web.HostLifetime.Font.invalidate");
        iTJSNativeInstance* instance = nullptr;
        if(classId < 0 || TJS_FAILED(context->NativeInstanceSupport(TJS_NIS_GETINSTANCE, classId, &instance)))
            return TJS_E_NATIVECLASSCRASH;
        const auto* font = dynamic_cast<HostLifetime*>(instance);
        if(!font || font->Identifier(vm) <= 0) return TJS_E_NATIVECLASSCRASH;
        if(result) result->Clear();
        if(count < policy.minimum) return TJS_E_BADPARAMCOUNT;
        if(!result && policy.measurement) return TJS_S_OK;
        krkr::ExecutionFrame delegation(2);
        return body.AsObjectClosureNoAddRef().FuncCall(0, nullptr, nullptr, result, count, args, context);
    }
};
class SystemUuid final : public tTJSNativeClassMethod {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit SystemUuid(Vm* vm) : tTJSNativeClassMethod(noOp), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        // Original createUUID generates random bytes even for an unused result.
        constexpr auto operation = u"System.createUUID";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 0, nullptr));
        if(!reply) TJS_eTJSError(u"System.createUUID returned no response");
        resolveReply(vm, *reply, result);
        return TJS_S_OK;
    }
};

// Preserve the original native conversion order even when the caller discards
// the result. The Web host presents a document; this wrapper never runs an OS
// command and does not reinterpret its integer acceptance result as a boolean.
class SystemShellExecute final : public tTJSNativeClassMethod {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit SystemShellExecute(Vm* vm) : tTJSNativeClassMethod(noOp), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        const ttstr target = *args[0];
        const ttstr parameters = count > 1 ? ttstr(*args[1]) : ttstr();
        tTJSVariant values[] = { tTJSVariant(target), tTJSVariant(parameters) };
        tTJSVariant* input[] = { &values[0], &values[1] };
        constexpr auto operation = u"System.shellExecute";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 2, input));
        if(!reply) TJS_eTJSError(u"System.shellExecute returned no response");
        tTJSVariant accepted;
        resolveReply(vm, *reply, &accepted);
        if(accepted.Type() != tvtInteger) TJS_eTJSError(u"System.shellExecute returned an invalid result");
        if(result) *result = accepted;
        return TJS_S_OK;
    }
};

// Run the engine's native collection hook on this TJS call stack. Calling the
// external collect export from a suspended host import would reenter the VM.
// Completely unused register blocks and free string blocks can be reclaimed;
// the addresses and values of all active or suspended registers stay intact.
class SystemCompact final : public tTJSNativeClassMethod {
    Vm* vm;
    bool command;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit SystemCompact(Vm* vm, bool command = false) : tTJSNativeClassMethod(noOp), vm(vm), command(command) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(command) {
            if(count < 1) return TJS_E_BADPARAMCOUNT;
            // System.system converts even a discarded argument. Web has
            // no command interpreter. Keep the failure return and the
            // original post-call maximum compaction without exporting text.
            const ttstr target(*args[0]);
            (void)target;
        }
        const tjs_int level = !command && count && args[0]->Type() != tvtVoid ? (tjs_int)*args[0] : 100;
        krkr::ExecutionFrame delegation(2);
        tTJSVariant value(level), failure;
        if(level >= 5) {
            // A native GC listener failure must not skip later compact hooks.
            // Cancellation and resource limits are control flow, not listener
            // failures; keep them outside this report-and-continue policy.
            try { vm->engine->DoGarbageCollection(); }
            catch(const krkr::ExecutionCancelled&) { throw; }
            catch(const krkr::ExecutionLimitError&) { throw; }
            catch(const eTJS& error) { failure = error.GetMessage(); }
            catch(const std::exception& error) { failure = ttstr(error.what()); }
        }
        tTJSVariant* input[] = { &value, &failure };
        constexpr auto operation = u"System.doCompact";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 2, input));
        if(!reply) TJS_eTJSError(u"System.doCompact returned no response");
        resolveReply(vm, *reply, nullptr);
        if(command && result) *result = static_cast<tjs_int>(-1);
        return TJS_S_OK;
    }
};

// Private bootstrap callback: lookup and invocation follow fixed SystemIntf's
// TVPFireOnApplicationActivateEvent. The bootstrap removes the temporary member.
class SystemApplicationEvent final : public tTJSNativeClassMethod {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit SystemApplicationEvent(Vm* vm) : tTJSNativeClassMethod(noOp), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        if(result) result->Clear();
        krkr::ExecutionFrame delegation(2);
        auto global = vm->engine->GetGlobalNoAddRef();
        if(!global) return TJS_S_OK;
        const bool active = args[0]->operator bool();
        tTJSVariant system, handler;
        tTJSVariantClosure callback;
        try {
            const auto status = global->PropGet(TJS_MEMBERMUSTEXIST, u"System", nullptr, &system, global);
            if(TJS_FAILED(status) || system.Type() != tvtObject) return TJS_S_OK;
            auto object = system.AsObjectClosureNoAddRef();
            if(!object.Object) return TJS_S_OK;
            object.PropGet(TJS_MEMBERMUSTEXIST, active ? u"onActivate" : u"onDeactivate", nullptr, &handler, nullptr);
            if(handler.Type() != tvtObject) return TJS_S_OK;
            callback = handler.AsObjectClosureNoAddRef();
        } catch(const eTJS& error) {
            tTJSVariant message(ttstr(u"Error in retrieving System.onActivate/onDeactivate : ") + error.GetMessage());
            tTJSVariant* input[] = { &message };
            constexpr auto operation = u"System.applicationReadError";
            std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 1, input));
            if(!reply) TJS_eTJSError(u"Application event logging returned no response");
            resolveReply(vm, *reply, nullptr);
            return TJS_S_OK;
        }
        // Deliberately outside the lookup catch: callback exceptions belong to
        // the ordinary event exception handler, and bound objthis is preserved.
        if(callback.Object) callback.FuncCall(0, nullptr, nullptr, nullptr, 0, nullptr, nullptr);
        return TJS_S_OK;
    }
};

// ScriptMgnIntf invokes a retrieved exception-handler closure with null
// objthis. A script call inside the event pump would inherit its private
// Dictionary instead. Keep this call on the current TJS stack: the closure
// preserves its bound receiver, or falls back to its function object.
class SystemInvokeExceptionHandler final : public tTJSNativeClassMethod {
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    SystemInvokeExceptionHandler() : tTJSNativeClassMethod(noOp) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(count != 2) return TJS_E_BADPARAMCOUNT;
        if(args[0]->Type() != tvtObject) return TJS_E_INVALIDTYPE;
        krkr::ExecutionFrame delegation(2);
        const auto callback = args[0]->AsObjectClosureNoAddRef();
        tTJSVariant response;
        // The fixed dispatcher reads the fresh result; it does not turn a
        // negative dispatch status into a new exception. Thrown errors escape.
        callback.FuncCall(0, nullptr, nullptr, &response, 1, args + 1, nullptr);
        if(result) *result = response;
        return TJS_S_OK;
    }
};

// SystemIntf assigns the registered native message holder even when the return
// value is unused. Unknown IDs return zero; no new holder is manufactured.
class SystemAssignMessage final : public tTJSNativeClassMethod {
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    SystemAssignMessage() : tTJSNativeClassMethod(noOp) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < 2) return TJS_E_BADPARAMCOUNT;
        krkr::ExecutionFrame delegation(2);
        const ttstr id = *args[0];
        const ttstr message = *args[1];
        const bool assigned = TJSAssignMessage(id.c_str(), message.c_str());
        if(result) *result = static_cast<tjs_int>(assigned);
        return TJS_S_OK;
    }
};

tjs_error singleValueHost(Vm* vm, const tjs_char* operation, tTJSVariant* result,
                          tTJSVariant* input = nullptr) {
    if(shuttingDown) return TJS_E_INVALIDOBJECT;
    std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation),
        input ? 1 : 0, input ? &input : nullptr));
    if(!reply) TJS_eTJSError(ttstr(operation) + u" returned no response");
    resolveReply(vm, *reply, result);
    return TJS_S_OK;
}

// These two members need the original native conversions before crossing JS:
// narrowing the int64 format via Number can discard the supported low 32 bits.
class ClipboardHasFormat final : public tTJSNativeClassMethod {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit ClipboardHasFormat(Vm* vm) : tTJSNativeClassMethod(noOp), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        const tjs_int format = *args[0];
        if(format != 1) {
            if(result) *result = static_cast<tjs_int>(0);
            return TJS_S_OK;
        }
        return singleValueHost(vm, u"Clipboard.hasText", result);
    }
};

class ClipboardText final : public tTJSNativeClassProperty {
    Vm* vm;
public:
    explicit ClipboardText(Vm* vm) : tTJSNativeClassProperty(nullptr, nullptr), vm(vm) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(!result) return TJS_E_FAIL;
        return singleValueHost(vm, u"Clipboard.read", result);
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(!input) return TJS_E_FAIL;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        tTJSVariant text{ttstr(*input)};
        return singleValueHost(vm, u"Clipboard.write", nullptr, &text);
    }
};

class HostProperty final : public tTJSDispatch {
    Vm* vm;
    ttstr prefix, member;
    int id, options;
    tjs_error dispatch(const tjs_char* suffix, tTJSVariant* result, const tTJSVariant* input) {
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        const ttstr operation = prefix + suffix;
        tTJSVariant identifier(id), key(member), converted;
        std::vector<tTJSVariant*> args{&identifier, &key};
        if(input) {
            converted = options & 4 ? tTJSVariant(static_cast<tjs_int>(input->operator bool())) : *input;
            args.push_back(&converted);
        }
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation.c_str(), operation.GetLen(), args.size(), args.data()));
        if(!reply) TJS_eTJSError(u"Host property returned no response");
        resolveReply(vm, *reply, result);
        return TJS_S_OK;
    }
public:
    HostProperty(Vm* vm, const tjs_char* prefix, int id, const tjs_char* member, int options)
        : vm(vm), prefix(prefix), member(member), id(id), options(options) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* name, tjs_uint32* hint, tTJSVariant* result, iTJSDispatch2* context) override {
        if(name) return tTJSDispatch::PropGet(flag, name, hint, result, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(!result) return TJS_E_FAIL;
        return dispatch(u".get", result, nullptr);
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* name, tjs_uint32* hint, const tTJSVariant* input, iTJSDispatch2* context) override {
        if(name) return tTJSDispatch::PropSet(flag, name, hint, input, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(!input) return TJS_E_FAIL;
        if(!(options & 1)) return TJS_E_ACCESSDENYED;
        return dispatch(u".set", nullptr, input);
    }
    tjs_error IsInstanceOf(tjs_uint32 flag, const tjs_char* name, tjs_uint32* hint, const tjs_char* type, iTJSDispatch2* context) override {
        if(!name && ttstr(type) == u"Property") return TJS_S_TRUE;
        return tTJSDispatch::IsInstanceOf(flag, name, hint, type, context);
    }
};

// Keep conversion on the calling TJS stack. In particular, argument errors
// belong to the game's VM instruction and the handler must retain ObjThis.
enum class DebugInput { Text, Clear, None, Lines, Handler };
struct DebugMethodPolicy {
    const tjs_char* name;
    const tjs_char* operation;
    DebugInput input;
};
constexpr DebugMethodPolicy debugMethods[] = {
    {u"message", u"Debug.message", DebugInput::Text},
    {u"notice", u"Debug.notice", DebugInput::Text},
    {u"startLogToFile", u"Debug.start", DebugInput::Clear},
    {u"logAsError", u"Debug.error", DebugInput::None},
    {u"getLastLog", u"Debug.last", DebugInput::Lines},
    {u"addLoggingHandler", u"Debug.add", DebugInput::Handler},
    {u"removeLoggingHandler", u"Debug.remove", DebugInput::Handler},
};

class DebugMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const DebugMethodPolicy& policy;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    DebugMethod(Vm* vm, const DebugMethodPolicy& policy)
        : tTJSNativeClassMethod(noOp), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        krkr::ExecutionFrame delegation(2);
        tTJSVariant value;
        switch(policy.input) {
        case DebugInput::Text: {
            if(!count) return TJS_E_BADPARAMCOUNT;
            if(count > 4096) TJS_eTJSError(u"Too many Debug arguments");
            // Check the same line limit as DebugLog before accumulating the
            // whole string, even if all arguments reuse a single long value.
            std::basic_string<tjs_char> text;
            for(tjs_int i = 0; i < count; ++i) {
                const ttstr part = *args[i];
                if(text.size() + part.GetLen() + (i ? 2 : 0) > 256 * 1024)
                    TJS_eTJSError(u"Debug message exceeds 256 Ki UTF-16 units");
                if(i) text += u", ";
                text.append(part.c_str(), part.GetLen());
            }
            value = ttstr(text.c_str(), text.size());
            break;
        }
        case DebugInput::Clear:
            value = static_cast<tjs_int>(count && args[0]->operator bool());
            break;
        case DebugInput::None:
            return singleValueHost(vm, policy.operation, nullptr);
        case DebugInput::Lines:
            value = static_cast<tjs_int64>(count ? static_cast<tjs_uint32>(args[0]->AsInteger()) : 2148);
            return singleValueHost(vm, policy.operation, result, &value);
        case DebugInput::Handler:
            if(!count) return TJS_E_BADPARAMCOUNT;
            return singleValueHost(vm, policy.operation, nullptr, args[0]);
        }
        return singleValueHost(vm, policy.operation, nullptr, &value);
    }
};

class DebugProperty final : public tTJSNativeClassProperty {
    Vm* vm;
    const tjs_char* operation;
    bool text;
    tTJSVariant panel;
public:
    DebugProperty(Vm* vm, const tjs_char* operation, bool text = false)
        : tTJSNativeClassProperty(nullptr, nullptr), vm(vm), operation(operation), text(text) {}
    explicit DebugProperty(iTJSDispatch2* object)
        : tTJSNativeClassProperty(nullptr, nullptr), vm(nullptr), operation(nullptr), text(false), panel(object, object) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(!result) return TJS_E_FAIL;
        if(operation) return singleValueHost(vm, operation, result);
        *result = panel;
        return TJS_S_OK;
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(!input) return TJS_E_FAIL;
        if(!operation) return TJS_E_ACCESSDENYED;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        tTJSVariant value = text ? tTJSVariant(ttstr(*input)) : tTJSVariant(static_cast<tjs_int>(input->operator bool()));
        return singleValueHost(vm, operation, nullptr, &value);
    }
};

static void registerDebug(Vm* vm, HostClass* object) {
    for(const auto& method : debugMethods)
        object->RegisterNCM(method.name, new DebugMethod(vm, method), u"Debug", nitMethod, TJS_STATICMEMBER);
    const auto add = [object](const tjs_char* name, DebugProperty* property) {
        object->RegisterNCM(name, property, u"Debug", nitProperty, TJS_STATICMEMBER);
    };
    add(u"logLocation", new DebugProperty(vm, u"Debug.location", true));
    add(u"logToFileOnError", new DebugProperty(vm, u"Debug.auto"));
    add(u"clearLogFileOnError", new DebugProperty(vm, u"Debug.clear"));
    // The two read-only properties own bound classes, local to this VM.
    for(int id = 0; id < 2; ++id) {
        const auto* name = id ? u"Controller" : u"Console";
        krkr::NativeOwner<HostClass> panel(new HostClass(name));
        panel->RegisterNCM(u"visible", new HostProperty(vm, u"Debug.panel", id, u"visible", 1 | 4),
            name, nitProperty, TJS_STATICMEMBER);
        add(id ? u"controller" : u"console", new DebugProperty(panel.get()));
    }
}

#include "event-sources.inc"
#include "menu-item.inc"
#include "draw-device.inc"
#include "system-graphics.inc"
#include "system-methods.inc"

// Pad instances carry only their host identity. HostLifetime owns retirement;
// neither this native slot nor the copied properties retain the TJS receiver.
class PadInstance final : public tTJSNativeInstance {
    Vm* vm;
    unsigned identifier = 0;
    bool constructing = false, constructed = false, invalidated = false;
public:
    explicit PadInstance(Vm* vm) : vm(vm) {}
    bool BelongsTo(Vm* context) const noexcept { return vm == context; }
    unsigned Identifier() const noexcept { return invalidated ? 0 : identifier; }
    tjs_error Construct(tjs_int, tTJSVariant**, iTJSDispatch2* owner) override {
        if(invalidated || shuttingDown) return TJS_E_INVALIDOBJECT;
        if(constructing || constructed) TJS_eTJSError(u"Pad has already been constructed");
        constructing = true;
        struct ConstructionScope { bool& value; ~ConstructionScope() { value = false; } } scope{constructing};
        tTJSVariant receiver(owner, owner), response;
        tTJSVariant* args[] = {&receiver};
        constexpr auto operation = u"Pad.construct";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 1, args));
        if(!reply) TJS_eTJSError(u"Pad.construct returned no response");
        resolveReply(vm, *reply, &response);
        if(response.Type() != tvtInteger && response.Type() != tvtReal)
            TJS_eTJSError(u"Pad.construct returned an invalid identity");
        const auto number = response.AsReal();
        if(!(number >= 1 && number <= 4294967295.0))
            TJS_eTJSError(u"Pad.construct returned an invalid identity");
        const auto id = static_cast<unsigned>(number);
        if(static_cast<tjs_real>(id) != number)
            TJS_eTJSError(u"Pad.construct returned an invalid identity");
        // The host has registered HostLifetime before returning this identity.
        // A failed host constructor leaves the native slot unconstructed.
        identifier = id;
        constructed = true;
        return TJS_S_OK;
    }
    void Invalidate() override { invalidated = true; identifier = 0; }
};

tjs_error padInstance(Vm* vm, tjs_int32 classId, iTJSDispatch2* receiver, PadInstance*& result) {
    if(!receiver) return TJS_E_NATIVECLASSCRASH;
    if(shuttingDown) return TJS_E_INVALIDOBJECT;
    const auto* object = dynamic_cast<tTJSCustomObject*>(receiver);
    if(object && !object->IsLifetimeValid()) return TJS_E_INVALIDOBJECT;
    iTJSNativeInstance* instance = nullptr;
    if(TJS_FAILED(receiver->NativeInstanceSupport(TJS_NIS_GETINSTANCE, classId, &instance)))
        return TJS_E_NATIVECLASSCRASH;
    result = dynamic_cast<PadInstance*>(instance);
    return result && result->BelongsTo(vm) ? TJS_S_OK : TJS_E_NATIVECLASSCRASH;
}

class PadConstructor final : public tTJSNativeClassConstructor {
    Vm* vm;
    tjs_int32 classId;
public:
    PadConstructor(Vm* vm, tjs_int32 classId)
        : tTJSNativeClassConstructor(nullptr), vm(vm), classId(classId) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassConstructor::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        PadInstance* instance = nullptr;
        const auto status = padInstance(vm, classId, receiver, instance);
        if(TJS_FAILED(status)) return status;
        // The original constructor ignores all arguments, including owner-like
        // objects. The actual receiver is the sole host lifetime owner.
        return instance->Construct(count, args, receiver);
    }
};

enum class PadConversion { Text, Integer, Boolean };
struct PadPropertyPolicy { const tjs_char* name; PadConversion conversion; };
constexpr PadPropertyPolicy padPropertyPolicies[] = {
    {u"text", PadConversion::Text}, {u"fileName", PadConversion::Text},
    {u"color", PadConversion::Integer}, {u"visible", PadConversion::Boolean},
    {u"title", PadConversion::Text}, {u"fontColor", PadConversion::Integer},
    {u"fontHeight", PadConversion::Integer}, {u"fontSize", PadConversion::Integer},
    {u"fontBold", PadConversion::Integer}, {u"fontItalic", PadConversion::Integer},
    {u"fontUnderline", PadConversion::Integer}, {u"fontStrikeOut", PadConversion::Integer},
    {u"fontFace", PadConversion::Text}, {u"readOnly", PadConversion::Boolean},
    {u"wordWrap", PadConversion::Boolean}, {u"opacity", PadConversion::Integer},
    {u"showStatusBar", PadConversion::Boolean}, {u"showScrollBars", PadConversion::Integer},
    {u"statusText", PadConversion::Text}, {u"borderStyle", PadConversion::Integer},
    {u"width", PadConversion::Integer}, {u"height", PadConversion::Integer},
    {u"top", PadConversion::Integer}, {u"left", PadConversion::Integer}
};
class PadProperty final : public tTJSNativeClassProperty {
    Vm* vm;
    tjs_int32 classId;
    PadPropertyPolicy policy;
    tjs_error dispatch(iTJSDispatch2* receiver, tTJSVariant* result, const tTJSVariant* input) {
        PadInstance* instance = nullptr;
        const auto status = padInstance(vm, classId, receiver, instance);
        if(TJS_FAILED(status)) return status;
        if(!instance->Identifier()) return TJS_E_NATIVECLASSCRASH;
        tTJSVariant identifier(static_cast<tjs_int64>(instance->Identifier())), key(policy.name), converted;
        tTJSVariant* args[] = {&identifier, &key, &converted};
        if(input) {
            // Narrow before crossing the JS boundary: int64 low bits and TJS
            // numeric-string/real truthiness must not depend on JS coercion.
            switch(policy.conversion) {
                case PadConversion::Text: converted = ttstr(*input); break;
                case PadConversion::Integer: converted = static_cast<tjs_int>(*input); break;
                case PadConversion::Boolean: converted = static_cast<tjs_int>(input->operator bool()); break;
            }
        }
        const auto operation = input ? u"Pad.set" : u"Pad.get";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), input ? 3 : 2, args));
        if(!reply) TJS_eTJSError(u"Pad property returned no response");
        resolveReply(vm, *reply, result);
        return TJS_S_OK;
    }
public:
    PadProperty(Vm* vm, tjs_int32 classId, PadPropertyPolicy policy)
        : tTJSNativeClassProperty(nullptr, nullptr), vm(vm), classId(classId), policy(policy) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, receiver);
        if(!receiver) return TJS_E_NATIVECLASSCRASH;
        if(!result) return TJS_E_FAIL;
        return dispatch(receiver, result, nullptr);
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, receiver);
        if(!receiver) return TJS_E_NATIVECLASSCRASH;
        if(!input) return TJS_E_FAIL;
        return dispatch(receiver, nullptr, input);
    }
};

class PadClass final : public tTJSNativeClass {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit PadClass(Vm* vm) : tTJSNativeClass(u"Pad"), vm(vm) {
        const auto classId = TJSRegisterNativeClass(u"Pad");
        SetClassID(classId);
        RegisterNCM(u"Pad", new PadConstructor(vm, classId), u"Pad", nitMethod);
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(noOp), u"Pad", nitMethod);
        for(const auto& policy : padPropertyPolicies)
            RegisterNCM(policy.name, new PadProperty(vm, classId, policy), u"Pad", nitProperty);
    }
    iTJSNativeInstance* CreateNativeInstance() override { return new PadInstance(vm); }
};


// The slot, rather than public script fields or an integer interface token,
// authenticates a built-in filter. Connected sound chains retain its receiver.
class PhaseVocoderInstance final : public tTJSNativeInstance {
    Vm* vm;
    unsigned identifier = 0;
    bool constructing = false, constructed = false, invalidated = false;
public:
    explicit PhaseVocoderInstance(Vm* vm) : vm(vm) {}
    bool BelongsTo(Vm* context) const noexcept { return vm == context; }
    unsigned Identifier() const noexcept { return invalidated ? 0 : identifier; }
    int HostIdentifier() const noexcept {
        return invalidated ? -1 : constructed ? static_cast<int>(identifier) : constructing ? 0 : -1;
    }
    tjs_error Construct(tjs_int, tTJSVariant**, iTJSDispatch2* owner) override {
        if(invalidated || shuttingDown) return TJS_E_INVALIDOBJECT;
        if(constructing || constructed) TJS_eTJSError(u"PhaseVocoder has already been constructed");
        constructing = true;
        struct ConstructionScope { bool& value; ~ConstructionScope() { value = false; } } scope{constructing};
        tTJSVariant receiver(owner, owner), response;
        tTJSVariant* args[] = {&receiver};
        constexpr auto operation = u"PhaseVocoder.construct";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), 1, args));
        if(!reply) TJS_eTJSError(u"PhaseVocoder.construct returned no response");
        resolveReply(vm, *reply, &response);
        if(response.Type() != tvtInteger && response.Type() != tvtReal)
            TJS_eTJSError(u"PhaseVocoder.construct returned an invalid identity");
        const auto number = response.AsReal();
        if(!(number >= 1 && number <= 2147483647.0))
            TJS_eTJSError(u"PhaseVocoder.construct returned an invalid identity");
        const auto id = static_cast<unsigned>(number);
        if(static_cast<tjs_real>(id) != number)
            TJS_eTJSError(u"PhaseVocoder.construct returned an invalid identity");
        identifier = id;
        constructed = true;
        return TJS_S_OK;
    }
    // Invalidation revokes script access. Its pure host settings and the PCM
    // chain remain owned by the connected sound until Clear/unload.
    void Invalidate() override { invalidated = true; }
};

tjs_error phaseVocoderInstance(Vm* vm, iTJSDispatch2* receiver, PhaseVocoderInstance*& result) {
    if(!receiver) return TJS_E_NATIVECLASSCRASH;
    if(shuttingDown) return TJS_E_INVALIDOBJECT;
    const auto* object = dynamic_cast<tTJSCustomObject*>(receiver);
    if(object && !object->IsLifetimeValid()) return TJS_E_INVALIDOBJECT;
    if(vm->phaseVocoderClassId < 0) return TJS_E_NATIVECLASSCRASH;
    iTJSNativeInstance* instance = nullptr;
    if(TJS_FAILED(receiver->NativeInstanceSupport(TJS_NIS_GETINSTANCE, vm->phaseVocoderClassId, &instance)))
        return TJS_E_NATIVECLASSCRASH;
    result = dynamic_cast<PhaseVocoderInstance*>(instance);
    return result && result->BelongsTo(vm) ? TJS_S_OK : TJS_E_NATIVECLASSCRASH;
}
class PhaseVocoderConstructor final : public tTJSNativeClassConstructor {
    Vm* vm;
public:
    explicit PhaseVocoderConstructor(Vm* vm) : tTJSNativeClassConstructor(nullptr), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassConstructor::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        PhaseVocoderInstance* instance = nullptr;
        const auto status = phaseVocoderInstance(vm, receiver, instance);
        if(TJS_FAILED(status)) return status;
        return instance->Construct(count, args, receiver);
    }
};
class PhaseVocoderProperty final : public tTJSNativeClassProperty {
    Vm* vm;
    ttstr name;
    tjs_error dispatch(iTJSDispatch2* receiver, tTJSVariant* result, const tTJSVariant* input) {
        PhaseVocoderInstance* instance = nullptr;
        const auto status = phaseVocoderInstance(vm, receiver, instance);
        if(TJS_FAILED(status)) return status;
        if(!instance->Identifier()) return TJS_E_NATIVECLASSCRASH;
        if(name == u"interface") {
            if(input) return TJS_E_ACCESSDENYED;
            // Web opaque token, deliberately not an executable native pointer.
            *result = static_cast<tjs_int64>(instance->Identifier());
            return TJS_S_OK;
        }
        tTJSVariant identifier(static_cast<tjs_int64>(instance->Identifier())), key(name), converted;
        tTJSVariant* args[] = {&identifier, &key, &converted};
        if(input) {
            if(name == u"window" || name == u"overlap") converted = static_cast<tjs_int>(*input);
            else converted = static_cast<tjs_real>(static_cast<float>(input->AsReal()));
        }
        const auto operation = input ? u"PhaseVocoder.set" : u"PhaseVocoder.get";
        std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), input ? 3 : 2, args));
        if(!reply) TJS_eTJSError(u"PhaseVocoder property returned no response");
        resolveReply(vm, *reply, result);
        return TJS_S_OK;
    }
public:
    PhaseVocoderProperty(Vm* vm, const tjs_char* name)
        : tTJSNativeClassProperty(nullptr, nullptr), vm(vm), name(name) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, receiver);
        if(!result) return TJS_E_FAIL;
        return dispatch(receiver, result, nullptr);
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, receiver);
        if(!input) return TJS_E_FAIL;
        return dispatch(receiver, nullptr, input);
    }
};
class PhaseVocoderClass final : public tTJSNativeClass {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit PhaseVocoderClass(Vm* vm) : tTJSNativeClass(u"PhaseVocoder"), vm(vm) {
        vm->phaseVocoderClassId = TJSRegisterNativeClass(u"PhaseVocoder");
        SetClassID(vm->phaseVocoderClassId);
        RegisterNCM(u"PhaseVocoder", new PhaseVocoderConstructor(vm), u"PhaseVocoder", nitMethod);
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(noOp), u"PhaseVocoder", nitMethod);
        for(const auto* name : {u"interface", u"window", u"overlap", u"pitch", u"time"})
            RegisterNCM(name, new PhaseVocoderProperty(vm, name), u"PhaseVocoder", nitProperty);
    }
    iTJSNativeInstance* CreateNativeInstance() override { return new PhaseVocoderInstance(vm); }
};

// This helper runs on the ordinary suspendable TJS stack. In particular an
// interface getter may execute script/host calls or throw: only negative native
// PropGet statuses are ignored, never exceptions raised by user code.
class PhaseVocoderSnapshot final : public tTJSNativeClassMethod {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit PhaseVocoderSnapshot(Vm* vm) : tTJSNativeClassMethod(noOp), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, receiver);
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        const auto array = args[0]->AsObjectClosureNoAddRef();
        if(!dynamic_cast<tTJSArrayObject*>(array.Object)) TJS_eTJSError(u"WaveSoundBuffer filters must be an Array");
        tTJSVariant value;
        const auto status = array.PropGet(0, u"count", nullptr, &value, nullptr);
        if(TJS_FAILED(status)) return status;
        const tjs_int size = value;
        if(size < 0 || size > 16) TJS_eTJSError(u"WaveSoundBuffer filter snapshot budget exceeded");
        std::vector<tTJSVariant> snapshot;
        for(tjs_int i = 0; i < size; ++i) {
            value.Clear();
            const auto itemStatus = array.PropGetByNum(0, i, &value, nullptr);
            if(TJS_FAILED(itemStatus)) return itemStatus;
            const auto filter = value.AsObjectClosureNoAddRef();
            tTJSVariant interfaceValue;
            if(TJS_FAILED(filter.PropGet(0, u"interface", nullptr, &interfaceValue, nullptr))) continue;
            PhaseVocoderInstance* instance = nullptr;
            if(TJS_FAILED(phaseVocoderInstance(vm, filter.Object, instance)) || !instance->Identifier() ||
                (filter.ObjThis && filter.ObjThis != filter.Object))
                TJS_eTJSError(u"WaveSoundBuffer filters require live native PhaseVocoder instances");
            snapshot.push_back(value);
        }
        krkr::NativeOwner<iTJSDispatch2> output(TJSCreateArrayObject());
        for(tjs_int i = 0; i < static_cast<tjs_int>(snapshot.size()); ++i) {
            const auto written = output->PropSetByNum(TJS_MEMBERENSURE | TJS_IGNOREPROP, i, &snapshot[i], output.get());
            if(TJS_FAILED(written)) return written;
        }
        if(result) *result = tTJSVariant(output.get(), output.get());
        return TJS_S_OK;
    }
};

#include "sound-buffers.inc"

template<typename Fn> Reply* capture(Fn fn) {
    krkr::CleanupErrors cleanup;
    auto reply = std::make_unique<Reply>();
    auto errorReply = [&] {
        cleanup.suppress();
        reply->kind = 1;
        try { reply->value.Clear(); } catch(...) {}
    };
    try { cleanup.rethrow(); fn(reply->value); cleanup.rethrow(); }
    catch(const krkr::ExecutionCancelled&) {
        errorReply();
        reply->value = u"Execution cancelled";
    } catch(const eTJSScriptError& error) {
        errorReply();
        reply->value = error.GetMessage();
        reply->name = error.GetBlockName() ? error.GetBlockName() : u"";
        reply->line = error.GetSourceLine() + 1;
        reply->trace = error.GetTrace();
    } catch(const eTJS& error) {
        errorReply();
        reply->value = error.GetMessage();
    } catch(const std::exception& error) {
        errorReply();
        reply->value = ttstr(error.what());
    }
    return reply.release();
}
template<typename Fn> Reply* captureVm(Vm* vm, Fn fn) {
    return capture([&](tTJSVariant& value) {
        try {
            vm->flushReleased();
            fn(value);
            krkr::throwCleanupError();
        } catch(...) {
            auto primary = std::current_exception();
            krkr::CleanupErrors secondary;
            secondary.suppress();
            try { vm->flushReleased(); } catch(...) {}
            std::rethrow_exception(primary);
        }
        // A finalizer can retire dependents without another host call. Finish
        // that work before returning this execution's reply to JavaScript.
        vm->flushReleased();
    });
}
}

extern "C" void krkr_vm_check_cancellation() {
    if(!shuttingDown && cancellation_requested()) throw krkr::ExecutionCancelled{};
}
extern "C" void krkr_vm_checkpoint() {
    krkr::throwCleanupError();
    if((++instructionCount & 2047) != 0) return;
    if(shuttingDown) return;
    if(emscripten_get_now() < deadline) return;
    if(yield_host(0)) throw krkr::ExecutionCancelled{};
    deadline = emscripten_get_now() + 8;
}

extern "C" int krkr_compiler_enter(int phase) {
    const int previous = compilerPhase;
    compilerPhase = phase;
    return previous;
}
extern "C" void krkr_compiler_leave(int previous) { compilerPhase = previous; }
extern "C" int krkr_diagnostic_phase() { return compilerPhase; }
API unsigned krkr_native_string_cells() { return TJSGetStringHeapAllocationCount(); }
API unsigned krkr_native_heap_usage() { return mallinfo().uordblks; }
API unsigned krkr_native_lifetime_stat(unsigned field) {
    switch(field) {
        case 0: return TJSGetPendingDestructions();
        case 1: return TJSGetDestructionDepth();
        case 2: return TJSGetPeakDestructionDepth();
        case 3: return TJSGetQueuedDestructions();
        case 4: return TJSGetLiveDispatchObjects();
        case 5: return TJSGetLiveChainHints();
        case 6: return TJSGetChainHits();
        case 7: return TJSGetChainMissesSkipped();
        default: return 0;
    }
}
API unsigned krkr_vm_script_blocks(Vm* vm) { return vm->engine->GetScriptBlockCount(); }
API unsigned krkr_vm_script_contexts(Vm* vm) { return vm->engine->GetScriptContextCount(); }
// Read-only private diagnostics. Snapshotting counts neither executes TJS nor
// retains objects; active registers may belong to a suspended native frame.
API unsigned krkr_vm_variant_stack_stat(Vm* vm, unsigned field) {
    const auto state = vm->engine->GetVariantArrayStack()->Inspect();
    switch(field) {
        case 0: return state.AllocatedBlocks;
        case 1: return state.UsingBlocks;
        case 2: return state.AllocatedSlots;
        case 3: return state.UsingSlots;
        default: return 0;
    }
}
extern "C" void krkr_compiler_checkpoint() {
    if(!compilerPhase || shuttingDown || emscripten_get_now() < deadline) return;
    if(yield_host(compilerPhase)) throw krkr::ExecutionCancelled{};
    deadline = emscripten_get_now() + 8;
}

// Each module owns one VM. The Web platform classes are compiled with their
// native-binding syntax before the selected game's compiler options take over.
API void krkr_set_script_operators(int globalEval, int compatAsterisk) {
    TJSEvalOperatorIsOnGlobal = globalEval != 0;
    TJSWarnOnNonGlobalEvalOperator = globalEval != 0;
    TJSUnaryAsteriskIgnoresPropAccess = compatAsterisk != 0;
}

static Vm* createVm(int debugMode, bool lowMemory) {
    auto vm = std::make_unique<Vm>();
    // Each module owns exactly one VM. Set immutable creation options before
    // tTJS acquires its balanced debug object map and stack tracer references.
    TJSEnableDebugMode = debugMode != 0;
    TJSWarnOnExecutionOnDeletingObject = TJSEnableDebugMode;
    // SysInitImpl selects the smallest object table before constructing the
    // engine. RebuildHash consults the same per-module limit after startup.
    TJSObjectHashBitsLimit = lowMemory ? 0 : 32;
    krkr_set_script_operators(0, 0);
    vm->engine = new tTJS();
    krkr::initializeTvpMessages();
    TJSGetRandomBits128 = fillRandomBits128;
    vm->console = std::make_unique<HostConsole>(vm.get());
    streamVm = vm.get();
    TJSCreateTextStreamForRead = createTextRead;
    TJSCreateTextStreamForWrite = createTextWrite;
    TJSCreateBinaryStreamForRead = createBinaryRead;
    TJSCreateBinaryStreamForWrite = createBinaryWrite;
    auto host = new HostFunction(vm.get());
    tTJSVariant value(host);
    host->Release();
    auto global = vm->engine->GetGlobalNoAddRef();
    global->PropSet(TJS_MEMBERENSURE, u"__host", nullptr, &value, global);
    return vm.release();
}
API Vm* krkr_create(int debugMode) { return createVm(debugMode, false); }
API Vm* krkr_create_low_memory(int debugMode) { return createVm(debugMode, true); }
extern "C" bool krkr_vm_is_shutting_down() { return shuttingDown; }
API void krkr_destroy(Vm* vm) { delete vm; }
API void krkr_set_console(Vm* vm, int enabled) { vm->engine->SetConsoleOutput(enabled ? vm->console.get() : nullptr); }
API int krkr_abi_version() { return 5; }
API int krkr_random_source_version() { return 1; }
API int krkr_native_messages_version() { return 4; }
API int krkr_native_midi_version() { return 1; }
API int krkr_window_input_version() { return 1; }
API int krkr_window_registration_version() { return 1; }
API int krkr_window_methods_version() { return 2; }
API int krkr_font_metrics_version() { return 3; }
API int krkr_layer_pixels_version() { return 1; }
API int krkr_layer_drawing_version() { return 1; }
API int krkr_layer_transfers_version() { return 1; }
API int krkr_layer_input_version() { return 1; }
API int krkr_layer_transitions_version() { return 1; }
API int krkr_video_overlay_version() { return 1; }
API int krkr_native_debug_version() { return 1; }
// No VM entry, release drain or CleanupErrors scope: this may be called by a
// host logger while a script import is suspended, without consuming its errors.
API Reply* krkr_format_tvp_message(const Reply* request) {
    auto reply = std::make_unique<Reply>();
    try {
        if(!request) TJS_eTJSError(u"Missing typed TVP message");
        reply->value = formatTvpReply(*request);
    } catch(const eTJS& error) {
        reply->kind = 1;
        reply->value = error.GetMessage();
    } catch(const std::exception& error) {
        reply->kind = 1;
        reply->value = ttstr(error.what());
    }
    return reply.release();
}
// Same non-reentrant lifetime as the TVP formatter, but no substitution and no
// access to the TVP catalog. In particular TJSReadError != TVPReadError.
API Reply* krkr_format_tjs_message(const Reply* request) {
    auto reply = std::make_unique<Reply>();
    try {
        if(!request) TJS_eTJSError(u"Missing typed TJS message");
        reply->value = formatTjsReply(*request);
    } catch(const eTJS& error) {
        reply->kind = 1;
        reply->value = error.GetMessage();
    } catch(const std::exception& error) {
        reply->kind = 1;
        reply->value = ttstr(error.what());
    }
    return reply.release();
}
// Startup options are strings, not expressions. Use the original variant
// conversion (TJSParseNumber -> int64 -> tjs_int) without entering a script,
// draining releases, or consuming a pending CleanupErrors scope.
API Reply* krkr_parse_option_integer(const Reply* request) {
    auto reply = std::make_unique<Reply>();
    try {
        if(!request || request->kind != 0 || request->value.Type() != tvtString || !request->args.empty())
            TJS_eTJSError(u"Invalid startup integer option");
        reply->value = static_cast<tjs_int>(request->value);
    } catch(const eTJS& error) {
        reply->kind = 1;
        reply->value = error.GetMessage();
    } catch(const std::exception& error) {
        reply->kind = 1;
        reply->value = ttstr(error.what());
    }
    return reply.release();
}
API Reply* krkr_execute(Vm* vm, const void* source, unsigned length, const tjs_char* name, int mode) {
    deadline = emscripten_get_now() + 8;
    return captureVm(vm, [&](tTJSVariant& value) {
        if(mode == 2) loadBinary(vm, static_cast<const tjs_uint8*>(source), length, &value, nullptr, name);
        else if(mode == 1) vm->engine->EvalExpression(static_cast<const tjs_char*>(source), &value, nullptr, name);
        else if(mode == 3) {
            vm->engine->SetInstallingBindings(true);
            struct Restore {
                tTJS* engine;
                ~Restore() { engine->SetInstallingBindings(false); }
            } restore{vm->engine};
            vm->engine->ExecScript(static_cast<const tjs_char*>(source), &value, nullptr, name);
        }
        else vm->engine->ExecScript(static_cast<const tjs_char*>(source), &value, nullptr, name);
    });
}
API Reply* krkr_compile(Vm* vm, const tjs_char* source, const tjs_char* name, int expression) {
    deadline = emscripten_get_now() + 8;
    return captureVm(vm, [&](tTJSVariant& value) {
        MemoryStream stream;
        vm->engine->CompileScript(source, &stream, true, true, expression != 0, name);
        value = tTJSVariant(stream.data.data(), stream.data.size());
    });
}
API Reply* krkr_invoke(Vm* vm, unsigned handle, Reply* arguments) {
    deadline = emscripten_get_now() + 8;
    return captureVm(vm, [&](tTJSVariant& value) {
        auto it = vm->handles.find(handle);
        if(it == vm->handles.end()) TJS_eTJSError(u"Invalid object handle");
        Reply call; call.kind = 2; call.value = it->second;
        if(arguments) {
            arguments->finishContainers();
            call.args.swap(arguments->args);
            call.name = arguments->name;
        }
        resolveReply(vm, call, &value);
    });
}
API Reply* krkr_collect(Vm* vm) {
    deadline = emscripten_get_now() + 8;
    return captureVm(vm, [](tTJSVariant&) {});
}
API Reply* krkr_reply_new(int kind) { auto r = new Reply(); r->kind = kind; return r; }
API void krkr_reply_delete(Reply* r) { delete r; }
API int krkr_reply_kind(Reply* r) { return r->kind; }
API tTJSVariant* krkr_reply_value(Reply* r) { return &r->value; }
API tTJSVariant* krkr_reply_arg(Reply* r) {
    if(!r || !r->containers.empty()) return nullptr;
    r->args.emplace_back();
    return &r->args.back();
}
// Allocate all callback destinations before capturing the first address.
// The host then accesses them by index and never grows this vector again.
API int krkr_reply_prepare_args(Reply* r, unsigned count) {
    if(!r || !r->args.empty() || !r->containers.empty()) return 0;
    if(count > Reply::maxArguments) return -1;
    try {
        r->argumentStorage.reserve(count, sizeof(tTJSVariant));
        r->args.resize(count);
        return 1;
    } catch(...) { return 0; }
}
API PendingContainer* krkr_reply_container(Reply* r, tTJSVariant* destination, int array, unsigned count) {
    if(!r || !destination || destination->Type() != tvtVoid) return nullptr;
    try {
        r->containers.emplace_back(std::make_unique<PendingContainer>(destination, array != 0, count));
        return r->containers.back().get();
    } catch(...) { return nullptr; }
}
API tTJSVariant* krkr_reply_field(PendingContainer* item, unsigned index, const tjs_char* key) {
    if(!item || index >= item->fields.size() || (key != nullptr) == item->array) return nullptr;
    try {
        if(key) item->names[index] = key;
        return &item->fields[index];
    } catch(...) { return nullptr; }
}
API void krkr_reply_name(Reply* r, const tjs_char* name) { r->name = name; }
API tTJSVariant* krkr_reply_context(Reply* r) { return &r->context; }
API void krkr_reply_script_options(Reply* r, int expression, int line) { r->expression = expression != 0; r->line = line; }
API const tjs_char* krkr_reply_source(Reply* r) { return r->name.c_str(); }
API int krkr_reply_line(Reply* r) { return r->line; }
API const tjs_char* krkr_reply_trace(Reply* r) { return r->trace.c_str(); }
API int krkr_value_type(tTJSVariant* v) { return v->Type(); }
API tjs_int64 krkr_value_integer(tTJSVariant* v) { return v->AsInteger(); }
API double krkr_value_real(tTJSVariant* v) { return v->AsReal(); }
API const void* krkr_value_data(tTJSVariant* v) {
    if(v->Type() == tvtString) { auto s = v->AsStringNoAddRef(); return s ? s->operator const tjs_char*() : u""; }
    auto bytes = v->AsOctetNoAddRef(); return bytes ? bytes->GetData() : nullptr;
}
API unsigned krkr_value_length(tTJSVariant* v) {
    if(v->Type() == tvtString) { auto s = v->AsStringNoAddRef(); return s ? s->GetLength() : 0; }
    auto bytes = v->AsOctetNoAddRef(); return bytes ? bytes->GetLength() : 0;
}
API int krkr_value_is_null(tTJSVariant* v) { return v->Type() == tvtObject && !v->AsObjectNoAddRef(); }
API void krkr_value_set_integer(tTJSVariant* v, tjs_int64 n) { *v = n; }
API void krkr_value_set_real(tTJSVariant* v, double n) { *v = n; }
API void krkr_value_set_text(tTJSVariant* v, const tjs_char* text, unsigned length) { *v = ttstr(text, length); }
API void krkr_value_set_bytes(tTJSVariant* v, const tjs_uint8* bytes, unsigned length) { *v = tTJSVariant(bytes, length); }
API void krkr_value_set_null(tTJSVariant* v) { *v = tTJSVariant(static_cast<iTJSDispatch2*>(nullptr)); }
API void krkr_value_set_trace_function(tTJSVariant* value) {
    auto method = TJSCreateNativeClassMethod(krkr::getScriptTrace);
    *value = tTJSVariant(method);
    method->Release();
}
API void krkr_value_set_midi_out_function(Vm* vm, tTJSVariant* value) {
    auto* method = new MidiOutMethod(vm);
    *value = tTJSVariant(method);
    method->Release();
}
API void krkr_value_set_scripts_class(Vm* vm, tTJSVariant* value) {
    auto object = krkr::createScriptsClass(vm->engine,
        [vm](const tjs_char* operation, std::vector<tTJSVariant> values, tTJSVariant* result) {
            if(shuttingDown) TJS_eTJSError(u"Runtime is shutting down");
            std::vector<tTJSVariant*> args;
            for(auto& arg : values) args.push_back(&arg);
            std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), args.size(), args.data()));
            if(!reply) TJS_eTJSError(u"Scripts host returned no response");
            resolveReply(vm, *reply, result);
        });
    *value = tTJSVariant(object);
    object->Release();
}
API void krkr_value_set_proxy(Vm* vm, tTJSVariant* value, const tjs_char* prefix, int id, const tjs_char* className) {
    auto proxy=new HostProxy(vm,prefix,id,className);
    *value=tTJSVariant(proxy,proxy);proxy->Release();
}
API int krkr_proxy_bind_owner(Vm* vm, tTJSVariant* value, unsigned handle) {
    if(shuttingDown || vm->released.count(handle) || value->Type() != tvtObject) return 0;
    auto found = vm->handles.find(handle);
    if(found == vm->handles.end() || found->second.Type() != tvtObject) return 0;
    const auto closure = found->second.AsObjectClosureNoAddRef();
    if(closure.ObjThis && closure.ObjThis != closure.Object) return 0;
    auto* owner = dynamic_cast<tTJSCustomObject*>(closure.Object);
    auto* proxy = dynamic_cast<HostProxy*>(value->AsObjectNoAddRef());
    if(!owner || !proxy || dynamic_cast<tTJSInterCodeContext*>(owner) || dynamic_cast<tTJSNativeClass*>(owner)) return 0;
    return proxy->BindOwner(owner);
}
API void krkr_value_set_class(Vm* vm, tTJSVariant* value, const tjs_char* prefix, int id, const tjs_char* className) {
    if(id == 0 && ttstr(prefix) == u"Video" && ttstr(className) == u"VideoOverlay") {
        krkr::NativeOwner<VideoOverlayClass> object(new VideoOverlayClass(vm));
        *value = tTJSVariant(object.get());
        return;
    }
    if(id == 0 && ttstr(prefix) == u"DrawDevice" && ttstr(className) == u"PassThroughDrawDevice") {
        krkr::NativeOwner<DrawDeviceClass> object(new DrawDeviceClass(vm));
        *value = tTJSVariant(object.get());
        return;
    }
    if(id == 0 && ttstr(prefix) == u"Menu" && ttstr(className) == u"MenuItem") {
        krkr::NativeOwner<MenuItemClass> object(new MenuItemClass(vm));
        *value = tTJSVariant(object.get());
        return;
    }
    if(id == 0 && ttstr(prefix) == u"Sound") {
        for(const auto& sound : soundTypes) {
            if(TJS_strcmp(className, sound.name)) continue;
            krkr::NativeOwner<SoundBufferClass> object(new SoundBufferClass(vm, sound));
            *value = tTJSVariant(object.get());
            return;
        }
        TJS_eTJSError(u"Unknown sound class");
    }
    if(id == 0 && ttstr(prefix) == u"Events" &&
       (ttstr(className) == u"Timer" || ttstr(className) == u"AsyncTrigger")) {
        krkr::NativeOwner<EventSourceClass> object(new EventSourceClass(vm, ttstr(className) == u"Timer"));
        *value = tTJSVariant(object.get());
        return;
    }
    if(id == 0 && ttstr(prefix) == u"Pad" && ttstr(className) == u"Pad") {
        krkr::NativeOwner<PadClass> object(new PadClass(vm));
        // Like the original global native-class registration, keep the class
        // closure unbound so super.Pad() receives the derived instance.
        *value = tTJSVariant(object.get());
        return;
    }
    if(id == 0 && ttstr(prefix) == u"PhaseVocoder" && ttstr(className) == u"PhaseVocoder") {
        krkr::NativeOwner<PhaseVocoderClass> object(new PhaseVocoderClass(vm));
        *value = tTJSVariant(object.get());
        return;
    }
    const bool system = id == 0 && ttstr(prefix) == u"System" && ttstr(className) == u"System";
    const bool storages = id == 0 && ttstr(prefix) == u"Storages" && ttstr(className) == u"Storages";
    krkr::NativeOwner<HostClass> object(new HostClass(className, system, storages));
    const bool clipboard = id == 0 && ttstr(prefix) == u"Clipboard" && ttstr(className) == u"Clipboard";
    const bool debug = id == 0 && ttstr(prefix) == u"Debug" && ttstr(className) == u"Debug";
    if(debug) registerDebug(vm, object.get());
    if(clipboard) {
        object->RegisterNCM(u"hasFormat", new ClipboardHasFormat(vm), u"Clipboard", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"asText", new ClipboardText(vm), u"Clipboard", nitProperty, TJS_STATICMEMBER);
    }
    if(system) {
        for(const auto& method : systemMethodPolicies)
            object->RegisterNCM(method.name, new SystemMethod(vm, method), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"getArgument", new StringLookupMethod(vm, u"System.getArgument"), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"createAppLock", new StringLookupMethod(vm, u"System.createAppLock"), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"touchImages", new SystemTouchImages(vm), u"System", nitMethod, TJS_STATICMEMBER);
        const auto setting = [&](const tjs_char* name, const tjs_char* operation, SystemSettingType type) {
            object->RegisterNCM(name, new SystemHostSetting(vm, operation, type), u"System", nitProperty, TJS_STATICMEMBER);
        };
        setting(u"processorNum", u"System.processorNum", SystemSettingType::ReadOnly);
        setting(u"drawThreadNum", u"System.drawThreadNum", SystemSettingType::Integer);
        setting(u"stayOnTop", u"System.stayOnTop", SystemSettingType::Boolean);
        setting(u"eventDisabled", u"System.eventDisabled", SystemSettingType::Boolean);
        setting(u"graphicCacheLimit", u"System.cacheLimit", SystemSettingType::Integer);
        setting(u"exitOnWindowClose", u"System.exitOnWindowClose", SystemSettingType::Integer);
        setting(u"exitOnNoWindowStartup", u"System.exitOnNoWindowStartup", SystemSettingType::Integer);
        setting(u"title", u"System.title", SystemSettingType::String);
        object->RegisterNCM(u"readRegValue", new StringLookupMethod(vm, u"System.readRegValue"), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"createUUID", new SystemUuid(vm), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"shellExecute", new SystemShellExecute(vm), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"doCompact", new SystemCompact(vm), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"system", new SystemCompact(vm, true), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"__applicationEvent", new SystemApplicationEvent(vm), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"__invokeExceptionHandler", new SystemInvokeExceptionHandler(), u"System", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"assignMessage", new SystemAssignMessage(), u"System", nitMethod, TJS_STATICMEMBER);
    }
    if(storages) {
        for(const auto& policy : storageMethodPolicies)
            object->RegisterNCM(policy.name, new StorageMethod(vm, policy), u"Storages", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"getLocalName", new StringLookupMethod(vm, u"Storages.getLocalName"), u"Storages", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"searchCD", new StringLookupMethod(vm, u"Storages.searchCD"), u"Storages", nitMethod, TJS_STATICMEMBER);
        object->RegisterNCM(u"selectFile", new StorageSelectFile(vm), u"Storages", nitMethod, TJS_STATICMEMBER);
    }
    // ScriptMgnIntf registers global classes with a null ObjThis. In
    // particular a member access must be able to supply its own receiver.
    // The console/controller objects belong to Debug and stay bound.
    if(system || storages || clipboard || debug) *value = tTJSVariant(object.get());
    else *value = tTJSVariant(object.get(), object.get());
}
// Font measurement and selection still retain a checked TJS function.
static const tTJSVariant* fontBindingBody(Vm* vm, unsigned handle) {
    if(vm->released.count(handle)) return nullptr;
    const auto found = vm->handles.find(handle);
    if(found == vm->handles.end() || found->second.Type() != tvtObject) return nullptr;
    auto* body = dynamic_cast<tTJSInterCodeContext*>(found->second.AsObjectNoAddRef());
    if(!body || !body->IsLifetimeValid()) return nullptr;
    const auto type = body->GetContextType();
    if(type != ctFunction && type != ctExprFunction) return nullptr;
    return &found->second;
}
// Version 3 adds glyph bounds and native Rect construction. Versions 1
// and 2 use the same export with their original, narrower method lists.
API int krkr_value_set_font_metric_method(Vm* vm, tTJSVariant* value,
    const tjs_char* member, unsigned handle) {
    if(shuttingDown || !vm || !value || !member) return 0;
    const FontMethodPolicy* policy = nullptr;
    for(const auto& entry : fontMethods) if(!TJS_strcmp(member, entry.name)) { policy = &entry; break; }
    if(!policy) return 0;
    const auto* body = fontBindingBody(vm, handle);
    if(!body) return 0;
    try {
        krkr::NativeOwner<FontMethod> method(new FontMethod(vm, *body, *policy));
        *value = tTJSVariant(method.get());
        return 1;
    } catch(...) { return 0; }
}
API unsigned krkr_tjs_version() { return TJSVersionHex; }
API unsigned krkr_native_system_version() { return 9; }
API unsigned krkr_native_pad_version() { return 1; }
API unsigned krkr_native_events_version() { return 1; }
API unsigned krkr_native_sound_buffers_version() { return 1; }
API unsigned krkr_native_menu_item_version() { return 2; }
API unsigned krkr_native_draw_device_version() { return 1; }
API unsigned krkr_native_phase_vocoder_version() { return 1; }
API int krkr_phase_vocoder_identifier(Vm* vm, unsigned handle) {
    if(shuttingDown || !vm || vm->released.count(handle)) return -1;
    const auto found = vm->handles.find(handle);
    if(found == vm->handles.end() || found->second.Type() != tvtObject) return -1;
    const auto closure = found->second.AsObjectClosureNoAddRef();
    if(closure.ObjThis && closure.ObjThis != closure.Object) return -1;
    PhaseVocoderInstance* instance = nullptr;
    if(TJS_FAILED(phaseVocoderInstance(vm, closure.Object, instance))) return -1;
    return instance->HostIdentifier();
}
API int krkr_bind_phase_vocoder_class(Vm* vm, unsigned handle) {
    if(shuttingDown || !vm || vm->released.count(handle)) return 0;
    const auto found = vm->handles.find(handle);
    if(found == vm->handles.end() || found->second.Type() != tvtObject) return 0;
    auto* object = dynamic_cast<tTJSInterCodeContext*>(found->second.AsObjectNoAddRef());
    if(!object || !object->IsLifetimeValid() || object->GetContextType() != ctClass) return 0;
    krkr::NativeOwner<PhaseVocoderClass> filter(new PhaseVocoderClass(vm));
    tTJSVariant value(filter.get());
    if(TJS_FAILED(object->PropSet(TJS_MEMBERENSURE | TJS_IGNOREPROP | TJS_STATICMEMBER,
        u"PhaseVocoder", nullptr, &value, object))) return 0;
    krkr::NativeOwner<PhaseVocoderSnapshot> snapshot(new PhaseVocoderSnapshot(vm));
    value = tTJSVariant(snapshot.get());
    return TJS_SUCCEEDED(object->PropSet(TJS_MEMBERENSURE | TJS_IGNOREPROP | TJS_STATICMEMBER,
        u"__snapshotPhaseVocoderFilters", nullptr, &value, object)) ? 1 : 0;
}
// Called only while assembling a fresh native-class reply, before publishing it.
API void krkr_class_property(Vm* vm, tTJSVariant* value, const tjs_char* prefix, int id, const tjs_char* member, int options) {
    auto* object = dynamic_cast<HostClass*>(value->AsObjectNoAddRef());
    if(!object) TJS_eTJSError(u"Host property requires a generic host class");
    object->RegisterNCM(member, new HostProperty(vm, prefix, id, member, options),
        object->GetClassName().c_str(), nitProperty, options & 2 ? TJS_STATICMEMBER : 0);
}
API void krkr_value_set_container(tTJSVariant* value, int array) {
    auto object = array ? TJSCreateArrayObject() : TJSCreateDictionaryObject();
    *value = tTJSVariant(object, object);
    object->Release();
}
// Only called on newly allocated containers owned by a reply under construction.
// IGNOREPROP keeps data fields from dispatching a script property while suspended.
API void krkr_data_put(tTJSVariant* value, const tjs_char* key, int index, tTJSVariant* member) {
    auto object = value->AsObjectNoAddRef();
    if(key) object->PropSet(TJS_MEMBERENSURE | TJS_IGNOREPROP, key, nullptr, member, object);
    else object->PropSetByNum(TJS_MEMBERENSURE | TJS_IGNOREPROP, index, member, object);
}
struct DataEnumerator final : tTJSDispatch {
    Reply* reply;
    explicit DataEnumerator(Reply* reply) : reply(reply) {}
    tjs_error FuncCall(tjs_uint32, const tjs_char*, tjs_uint32*, tTJSVariant* result,
                      tjs_int count, tTJSVariant** args, iTJSDispatch2*) override {
        if(count == 3 && !(args[1]->AsInteger() & TJS_HIDDENMEMBER)) {
            if(reply->args.size() >= 200000) TJS_eTJSError(u"Data snapshot exceeds member budget");
            reply->args.push_back(*args[0]);
            reply->args.push_back(*args[2]);
        }
        if(result) *result = (tjs_int)1;
        return TJS_S_OK;
    }
};
API Reply* krkr_data_entries(Vm* vm, unsigned handle) {
    auto reply = std::make_unique<Reply>();
    try {
        auto found = vm->handles.find(handle);
        if(vm->released.count(handle) || found == vm->handles.end()) TJS_eTJSError(u"Released object handle");
        auto object = found->second.AsObjectNoAddRef();
        tTJSArrayNI* array = nullptr;
        if(dynamic_cast<tTJSArrayObject*>(object) && TJS_SUCCEEDED(object->NativeInstanceSupport(
            TJS_NIS_GETINSTANCE, TJSGetArrayClassID(), (iTJSNativeInstance**)&array))) {
            if(array->Items.size() > 100000) TJS_eTJSError(u"Data snapshot exceeds member budget");
            reply->kind = 6;
            reply->args.assign(array->Items.begin(), array->Items.end());
        } else if(auto dictionary = dynamic_cast<tTJSDictionaryObject*>(object)) {
            reply->kind = 5;
            DataEnumerator callback(reply.get());
            tTJSVariantClosure closure(&callback, nullptr);
            dictionary->tTJSCustomObject::EnumMembers(TJS_IGNOREPROP, &closure, dictionary);
        } else TJS_eTJSError(u"Data snapshot requires an Array or Dictionary without script properties");
    } catch(const eTJS& error) { reply->kind = 1; reply->value = error.GetMessage(); }
    return reply.release();
}
API unsigned krkr_data_identity(Vm* vm, unsigned handle) {
    auto found = vm->handles.find(handle);
    return found == vm->handles.end() ? 0 : (unsigned)(uintptr_t)found->second.AsObjectNoAddRef();
}
// Read the exact TJS closure pair without invoking script or retaining a new
// handle. The caller must retain the closure while using this identity as a key.
API uint64_t krkr_closure_identity(Vm* vm, unsigned handle) {
    static_assert(sizeof(void*) == 4, "Closure identity uses WASM32 addresses");
    auto found = vm->handles.find(handle);
    if(vm->released.count(handle) || found == vm->handles.end()) return 0;
    const auto closure = found->second.AsObjectClosureNoAddRef();
    return (static_cast<uint64_t>(reinterpret_cast<uintptr_t>(closure.Object)) << 32) |
        static_cast<uint64_t>(reinterpret_cast<uintptr_t>(closure.ObjThis));
}
API unsigned krkr_reply_arg_count(Reply* reply) { return reply->args.size(); }
API tTJSVariant* krkr_reply_arg_at(Reply* reply, unsigned index) { return &reply->args.at(index); }
// Fonts use a small Dictionary on each measurement and draw. Pack its
// already-enumerated scalars without retaining members or calling properties.
// Each string is (UTF-16 address, length), each int32 is (bits, UINT32_MAX).
// The borrower must finish before the next request or deletion of this reply.
API const unsigned* krkr_data_scalar_words(Vm* vm, Reply* reply) {
    static_assert(sizeof(unsigned) == 4 && sizeof(void*) == 4, "WASM32 scalar snapshot");
    const auto count = reply->args.size();
    if(reply->kind != 5 || !count || count % 2 || count > sizeof(vm->scalarWords) / (2 * sizeof(unsigned)))
        return nullptr;
    for(std::size_t i = 0; i < count; ++i) {
        auto* value = &reply->args[i];
        auto* words = vm->scalarWords + 2 * i;
        if(value->Type() == tvtString) {
            words[0] = reinterpret_cast<unsigned>(krkr_value_data(value));
            words[1] = krkr_value_length(value);
        } else if((i & 1) && value->Type() == tvtInteger) {
            const auto n = value->AsInteger();
            if(n < -2147483648LL || n > 2147483647LL) return nullptr;
            words[0] = static_cast<unsigned>(n);
            words[1] = 0xffffffffu;
        } else return nullptr;
    }
    return vm->scalarWords;
}
namespace {
EM_JS(double, dispatch_width, (Vm* vm, int font, unsigned character, const unsigned* words, unsigned count), {
    const read = Module['immediateWidth'];
    if (!read) return NaN;
    try {
        const width = read(vm, font, character, words, count);
        return Number.isSafeInteger(width) ? width : NaN;
    } catch (_) { return NaN; }
});
const unsigned* borrowFontFields(Vm* vm, tTJSVariant& value, Reply& fields) {
    if(value.Type() != tvtObject) return nullptr;
    auto* data = dynamic_cast<tTJSDictionaryObject*>(value.AsObjectNoAddRef());
    tjs_int count = 0;
    // GetCount includes hidden class members. Bound enumeration before
    // allocating, then apply the ordinary snapshot limit of 16 public pairs.
    if(!data || TJS_FAILED(data->tTJSCustomObject::GetCount(&count, nullptr, nullptr, data)) ||
       count < 1 || count > 64) return nullptr;
    fields.kind = 5;
    fields.args.reserve(32);
    DataEnumerator callback(&fields);
    tTJSVariantClosure closure(&callback, nullptr);
    if(TJS_FAILED(data->tTJSCustomObject::EnumMembers(TJS_IGNOREPROP, &closure, data))) return nullptr;
    const auto* words = krkr_data_scalar_words(vm, &fields);
    if(!words) return nullptr;
    for(std::size_t i = 1; i < 2 * fields.args.size(); i += 2)
        if(words[i] != 0xffffffffu && words[i] > 128) return nullptr;
    return words;
}
bool immediateWidth(Vm* vm, tTJSVariant** args, tTJSVariant* result) {
    if(!result || !canReadImmediately(vm) || args[1]->Type() != tvtString ||
       args[2]->Type() != tvtObject || args[4]->Type() != tvtString) return false;
    const auto* method = args[4]->AsStringNoAddRef();
    const auto* text = args[1]->AsStringNoAddRef();
    if(!method || method->GetLength() != 12 || TJS_strcmp(method->operator const tjs_char*(), u"getTextWidth") ||
       !text || text->GetLength() != 1) return false;
    const auto character = text->operator const tjs_char*()[0];
    if(!character) return false;
    const int id = immediateFontId(vm, *args[3]);
    if(!id) return false;
    Reply fields;
    const auto* words = borrowFontFields(vm, *args[2], fields);
    if(!words) return false;
    const auto width = dispatch_width(vm, id, character, words, fields.args.size());
    if(width != width) return false;
    krkr_vm_check_cancellation();
    *result = static_cast<tjs_int64>(width);
    return true;
}
EM_JS(int, dispatch_cell, (Vm* vm, int layer, unsigned character, const unsigned* words, unsigned count, const unsigned* values), {
    const draw = Module['immediateText'];
    if (!draw) return 0;
    try { return draw(vm, layer, character, words, count, values) === true ? 1 : 0; }
    catch (_) { return -1; }
});
bool immediateText(Vm* vm, tTJSVariant** args) {
    if(!canReadImmediately(vm) || args[0]->Type() != tvtInteger || args[3]->Type() != tvtString) return false;
    const auto id = args[0]->AsInteger();
    const auto* text = args[3]->AsStringNoAddRef();
    if(id <= 0 || id > 0x7fffffff || !text || text->GetLength() != 1) return false;
    const auto character = text->operator const tjs_char*()[0];
    if(!character) return false;
    // x, y, RGB, opacity, AA, shadow level, RGB, radius and offsets.
    // All except the flag use Layer.text's int32 narrowing, even for
    // int64 aliases. Do not coerce objects in this optional path.
    constexpr unsigned indices[] = {1, 2, 4, 6, 7, 8, 9, 10, 11, 12};
    unsigned values[10];
    for(unsigned at = 0; at < 10; ++at) {
        const auto* value = args[indices[at]];
        if(value->Type() != tvtInteger) return false;
        const auto n = value->AsInteger();
        if(at == 4 && n != 0 && n != 1) return false;
        values[at] = static_cast<unsigned>(n);
    }
    Reply fields;
    const auto* words = borrowFontFields(vm, *args[5], fields);
    if(!words) return false;
    const int status = dispatch_cell(vm, static_cast<int>(id), character, words, fields.args.size(), values);
    // A throwing host may already have drawn the shadow. Never replay.
    if(status < 0) TJS_eTJSError(u"Cached Layer.drawText failed");
    return status == 1;
}
}
API unsigned krkr_value_pin(Vm* vm, tTJSVariant* value) {
    const auto id = vm->nextHandle++;
    vm->handles.emplace(id, *value);
    return id;
}
API unsigned krkr_handle_retain(Vm* vm, unsigned id) {
    if(vm->released.count(id)) return 0;
    auto it = vm->handles.find(id); if(it == vm->handles.end()) return 0;
    return krkr_value_pin(vm, &it->second);
}
// Finalizers can call async host functions. Reclaim on the next native execution
// boundary (or after a host import returns), never inside a synchronous JS setter.
API void krkr_handle_release(Vm* vm, unsigned id) { if(vm->handles.count(id)) vm->released.insert(id); }
API int krkr_value_set_handle(Vm* vm, tTJSVariant* v, unsigned id) {
    if(vm->released.count(id)) return 0;
    auto it = vm->handles.find(id); if(it == vm->handles.end()) return 0;
    *v = it->second; return 1;
}
API unsigned krkr_handle_count(Vm* vm) { return vm->handles.size() - vm->released.size(); }
API unsigned krkr_pending_handle_count(Vm* vm) { return vm->released.size(); }
// A retiring value has already left released/handles while its finalizer runs.
// Nested host continuations must not mistake an empty queue for a finished drain.
API int krkr_release_draining(Vm* vm) { return vm->drainingReleased ? 1 : 0; }

// Observe an actual instance, not an arbitrary function/context closure. Tokens
// are never reused within this VM; they cannot accidentally name a new object
// when the native allocator reuses an address.
API unsigned krkr_owner_observe(Vm* vm, unsigned handle) {
    if(shuttingDown || !vm->nextOwner || vm->released.count(handle)) return 0;
    auto found = vm->handles.find(handle);
    if(found == vm->handles.end() || found->second.Type() != tvtObject) return 0;
    const auto closure = found->second.AsObjectClosureNoAddRef();
    if(closure.ObjThis && closure.ObjThis != closure.Object) return 0;
    auto* owner = dynamic_cast<tTJSCustomObject*>(closure.Object);
    if(!owner || !owner->IsLifetimeValid()) return 0;
    if(dynamic_cast<tTJSInterCodeContext*>(owner) || dynamic_cast<tTJSNativeClass*>(owner)) return 0;
    KrkrCompilerScope observationPhase(12);
    try {
        const auto id = vm->nextOwner++;
        auto record = std::make_unique<WeakOwner>(vm, id, owner, closure.ObjThis != nullptr);
        if(!record->observer.Attach(owner)) return 0;
        vm->owners.emplace(id, std::move(record));
        return id;
    } catch(...) { return 0; }
}
// Compare a borrowed argument's Object with a live observation. The bound
// ObjThis may be unrelated. Do not upgrade, run script or expose addresses.
API int krkr_owner_matches(Vm* vm, unsigned token, unsigned handle) {
    if(shuttingDown || !vm || vm->released.count(handle)) return 0;
    const auto observation = vm->owners.find(token);
    if(observation == vm->owners.end()) return 0;
    const auto value = vm->handles.find(handle);
    if(value == vm->handles.end() || value->second.Type() != tvtObject) return 0;
    auto* owner = observation->second->owner;
    return owner && owner->IsLifetimeValid() && value->second.AsObjectNoAddRef() == owner;
}
API unsigned krkr_owner_upgrade(Vm* vm, unsigned token) {
    vm->ownerUpgradeFailed = false;
    if(shuttingDown) return 0;
    auto found = vm->owners.find(token);
    if(found == vm->owners.end()) return 0;
    auto* owner = found->second->owner;
    if(!owner || !owner->IsLifetimeValid()) return 0;
    KrkrCompilerScope upgradePhase(13);
    try {
        tTJSVariant value(owner, found->second->boundContext ? owner : nullptr);
        return krkr_value_pin(vm, &value);
    } catch(...) {
        // This synchronous export cannot unwind an allocation exception through
        // the JavaScript scheduler. Distinguish failure from an expired token.
        vm->ownerUpgradeFailed = true;
        return 0;
    }
}
// A freshly constructed reply owns this closure directly. Returning a weak
// reference must not allocate a host handle whose release would outlive the
// native reply. Expired or explicitly revoked references become script null.
API void krkr_value_set_owner(Vm* vm, tTJSVariant* value, unsigned token) {
    if(!readObservedOwner(vm, token, value))
        *value = tTJSVariant(static_cast<iTJSDispatch2*>(nullptr));
}
API int krkr_owner_upgrade_failed(Vm* vm) { return vm->ownerUpgradeFailed; }
API void krkr_owner_unobserve(Vm* vm, unsigned token) { vm->owners.erase(token); }
API unsigned krkr_owner_count(Vm* vm) { return vm->owners.size(); }

static unsigned observeIdentity(Vm* vm, tTJSCustomObject* owner, bool boundContext) {
    if(shuttingDown || !owner || !owner->IsIdentityAlive() ||
        dynamic_cast<tTJSInterCodeContext*>(owner) || dynamic_cast<tTJSNativeClass*>(owner)) return 0;
    // An expired/unsuitable instance is not an allocation failure. Exhausting
    // the bounded token table is, and must not silently turn into missed input.
    if(!vm->nextIdentity || vm->identities.size() >= 4096) {
        vm->identityObserveFailed = true;
        return 0;
    }
    KrkrCompilerScope observationPhase(12);
    try {
        const auto id = vm->nextIdentity++;
        auto record = std::make_unique<ObjectIdentity>(vm, id, owner, boundContext);
        if(!record->observer.Attach(owner)) return 0;
        vm->identities.emplace(id, std::move(record));
        return id;
    } catch(...) {
        vm->identityObserveFailed = true;
        return 0;
    }
}
API unsigned krkr_identity_observe(Vm* vm, unsigned handle) {
    vm->identityObserveFailed = false;
    if(shuttingDown || vm->released.count(handle)) return 0;
    auto found = vm->handles.find(handle);
    if(found == vm->handles.end() || found->second.Type() != tvtObject) return 0;
    const auto closure = found->second.AsObjectClosureNoAddRef();
    if(closure.ObjThis && closure.ObjThis != closure.Object) return 0;
    return observeIdentity(vm, dynamic_cast<tTJSCustomObject*>(closure.Object), closure.ObjThis != nullptr);
}
API unsigned krkr_identity_observe_owner(Vm* vm, unsigned token) {
    vm->identityObserveFailed = false;
    if(shuttingDown) return 0;
    auto found = vm->owners.find(token);
    if(found == vm->owners.end()) return 0;
    const auto& record = *found->second;
    // Observe directly without even a temporary strong handle. The resource
    // token must still be valid here; only the new identity survives invalidate.
    if(!record.owner || !record.owner->IsLifetimeValid()) return 0;
    return observeIdentity(vm, record.owner, record.boundContext);
}
API int krkr_identity_observe_failed(Vm* vm) { return vm->identityObserveFailed; }
API int krkr_identity_alive(Vm* vm, unsigned token) {
    if(shuttingDown) return 0;
    auto found = vm->identities.find(token);
    return found != vm->identities.end() && found->second->owner &&
        found->second->owner->IsIdentityAlive();
}
API unsigned krkr_identity_upgrade(Vm* vm, unsigned token) {
    vm->identityUpgradeFailed = false;
    if(!krkr_identity_alive(vm, token)) return 0;
    const auto& record = *vm->identities.find(token)->second;
    KrkrCompilerScope upgradePhase(13);
    try {
        tTJSVariant value(record.owner, record.boundContext ? record.owner : nullptr);
        return krkr_value_pin(vm, &value);
    } catch(...) {
        vm->identityUpgradeFailed = true;
        return 0;
    }
}
API int krkr_identity_upgrade_failed(Vm* vm) { return vm->identityUpgradeFailed; }
API void krkr_value_set_identity(Vm* vm, tTJSVariant* value, unsigned token) {
    if(krkr_identity_alive(vm, token)) {
        const auto& record = *vm->identities.find(token)->second;
        // Own the instance in the actual native reply, not an extra host handle.
        // Invalid instances remain invalid; this restores no members/resources.
        *value = tTJSVariant(record.owner, record.boundContext ? record.owner : nullptr);
        return;
    }
    *value = tTJSVariant(static_cast<iTJSDispatch2*>(nullptr));
}
API void krkr_identity_unobserve(Vm* vm, unsigned token) { vm->identities.erase(token); }
API unsigned krkr_identity_count(Vm* vm) { return vm->identities.size(); }

static tTJSCustomObject* lifetimeInstance(Vm* vm, unsigned handle) {
    if(vm->released.count(handle)) return nullptr;
    auto found = vm->handles.find(handle);
    if(found == vm->handles.end() || found->second.Type() != tvtObject) return nullptr;
    const auto closure = found->second.AsObjectClosureNoAddRef();
    if(closure.ObjThis && closure.ObjThis != closure.Object) return nullptr;
    auto* object = dynamic_cast<tTJSCustomObject*>(closure.Object);
    if(!object || !object->IsLifetimeValid() || dynamic_cast<tTJSInterCodeContext*>(object) ||
        dynamic_cast<tTJSNativeClass*>(object)) return nullptr;
    return object;
}
API int krkr_owner_register_native(Vm* vm, unsigned handle, const tjs_char* operation, unsigned length, unsigned identifier, unsigned stateHandle) {
    if(shuttingDown || !operation || !length || length > 128) return 0;
    auto* owner = lifetimeInstance(vm, handle);
    if(!owner) return 0;
    try {
        tTJSVariant state;
        if(stateHandle) {
            auto found = vm->handles.find(stateHandle);
            if(vm->released.count(stateHandle) || found == vm->handles.end() || found->second.Type() != tvtObject) return 0;
            state = found->second;
        }
        auto record = std::make_unique<HostLifetime>(vm, owner, ttstr(operation, length), identifier, state);
        iTJSNativeInstance* pointer = record.get();
        const auto className = ttstr(u"krkr2-web.HostLifetime.") + ttstr(operation, length);
        const auto classId = TJSRegisterNativeClass(className.c_str());
        if(TJS_FAILED(owner->NativeInstanceSupport(TJS_NIS_REGISTER, classId, &pointer))) return 0;
        record.release();
        return 1;
    } catch(...) { return 0; }
}
API unsigned krkr_native_hook_count() { return nativeLifetimeCount; }
API double krkr_owner_native_identifier(Vm* vm, unsigned handle, const tjs_char* operation, unsigned length) {
    if(shuttingDown || !vm || !operation || !length || length > 128 || vm->released.count(handle)) return -1;
    auto found = vm->handles.find(handle);
    if(found == vm->handles.end() || found->second.Type() != tvtObject) return -1;
    auto* owner = found->second.AsObjectNoAddRef();
    if(!owner) return -1;
    try {
        const auto className = ttstr(u"krkr2-web.HostLifetime.") + ttstr(operation, length);
        const auto classId = TJSFindNativeClassID(className.c_str());
        if(classId < 0) return -1;
        iTJSNativeInstance* pointer = nullptr;
        if(TJS_FAILED(owner->NativeInstanceSupport(TJS_NIS_GETINSTANCE, classId, &pointer))) return -1;
        const auto* record = dynamic_cast<HostLifetime*>(pointer);
        return record ? record->Identifier(vm) : -1;
    } catch(...) { return -1; }
}
API unsigned krkr_owner_bind_dependent(Vm* vm, unsigned ownerHandle, unsigned dependentHandle) {
    if(shuttingDown || !vm->nextDependent || vm->dependents.size() >= 4096) return 0;
    auto* owner = lifetimeInstance(vm, ownerHandle);
    auto* dependent = lifetimeInstance(vm, dependentHandle);
    if(!owner || !dependent || owner == dependent) return 0;
    KrkrCompilerScope dependentPhase(14);
    try {
        auto record = std::make_unique<DependentOwner>(dependent);
        if(!record->ownerObserver.Attach(owner) || !record->dependentObserver.Attach(dependent)) return 0;
        const auto token = vm->nextDependent++;
        vm->dependents.emplace(token, std::move(record));
        return token;
    } catch(...) { return 0; }
}
API void krkr_owner_unbind_dependent(Vm* vm, unsigned token) {
    auto found = vm->dependents.find(token);
    // A drain extracts the binding before invoking script. Revocation cannot
    // undo an invalidation that has already started or affect a replacement.
    if(found == vm->dependents.end()) return;
    auto& record = *found->second;
    record.ownerObserver.Detach();
    record.dependentObserver.Detach();
    record.invalidate = false;
    record.queued = true;
    // Never erase the node here: its last dependent reference can execute a
    // suspendable finalizer. The ordinary VM drain owns that release.
}
API unsigned krkr_dependent_count(Vm* vm) { return vm->dependents.size(); }
API unsigned krkr_pending_invalidation_count(Vm* vm) {
    return std::count_if(vm->dependents.begin(), vm->dependents.end(),
        [](const auto& item) { return item.second->queued; });
}
