//---------------------------------------------------------------------------
/*
        TJS2 Script Engine
        Copyright (C) 2000 W.Dee <dee@kikyou.info> and contributors

        See details of license at "license.txt"
*/
//---------------------------------------------------------------------------
// TJS2 "Object" class implementation
//---------------------------------------------------------------------------
#include "tjsCommHead.h"
#include "WebHost.h"
#include "NativeOwnership.h"
#include <new>

#include "tjsObject.h"
#include "tjsUtils.h"
#include "tjsNative.h"
#include "tjsHashSearch.h"
#include "tjsGlobalStringMap.h"
#include "tjsDebug.h"

namespace TJS {

    // Iterative overflow queue for reference-count destruction. It owns the
    // transferred last reference; no allocation is needed while reclaiming.
    static unsigned DestructionDepth = 0, PendingDestructions = 0;
    static unsigned PeakDestructionDepth = 0, QueuedDestructions = 0;
    static unsigned LiveDispatchObjects = 0;
    static unsigned LiveChainHints = 0, ChainHits = 0, ChainMissesSkipped = 0;
    static bool DrainingDestructions = false;
    static tTJSDispatch* DestructionHead = nullptr;
    static tTJSDispatch* DestructionTail = nullptr;
    unsigned TJSGetPendingDestructions() { return PendingDestructions; }
    unsigned TJSGetDestructionDepth() { return DestructionDepth; }
    unsigned TJSGetPeakDestructionDepth() { return PeakDestructionDepth; }
    unsigned TJSGetQueuedDestructions() { return QueuedDestructions; }
    unsigned TJSGetLiveDispatchObjects() { return LiveDispatchObjects; }
    unsigned TJSGetLiveChainHints() { return LiveChainHints; }
    unsigned TJSGetChainHits() { return ChainHits; }
    unsigned TJSGetChainMissesSkipped() { return ChainMissesSkipped; }

    //---------------------------------------------------------------------------
    // utility functions
    //---------------------------------------------------------------------------
    //---------------------------------------------------------------------------
    void TJSDoVariantOperation(tjs_int op, tTJSVariant &target,
                               const tTJSVariant *param) {
        switch(op) {
            case TJS_OP_BAND:
                target.operator&=(*param);
                return;
            case TJS_OP_BOR:
                target.operator|=(*param);
                return;
            case TJS_OP_BXOR:
                target.operator^=(*param);
                return;
            case TJS_OP_SUB:
                target.operator-=(*param);
                return;
            case TJS_OP_ADD:
                target.operator+=(*param);
                return;
            case TJS_OP_MOD:
                target.operator%=(*param);
                return;
            case TJS_OP_DIV:
                target.operator/=(*param);
                return;
            case TJS_OP_IDIV:
                target.idivequal(*param);
                return;
            case TJS_OP_MUL:
                target.operator*=(*param);
                return;
            case TJS_OP_LOR:
                target.logicalorequal(*param);
                return;
            case TJS_OP_LAND:
                target.logicalandequal(*param);
                return;
            case TJS_OP_SAR:
                target.operator>>=(*param);
                return;
            case TJS_OP_SAL:
                target.operator<<=(*param);
                return;
            case TJS_OP_SR:
                target.rbitshiftequal(*param);
                return;
            case TJS_OP_INC:
                target.increment();
                return;
            case TJS_OP_DEC:
                target.decrement();
                return;
        }
    }
    //---------------------------------------------------------------------------

    /*[C*/
    //---------------------------------------------------------------------------
    // tTJSDispatch
    //---------------------------------------------------------------------------
    tTJSObjectIdentityObserver::tTJSObjectIdentityObserver(
        void (*notify)(void *) noexcept, void *context) noexcept
        : Notify(notify), Context(context) {}

    tTJSObjectIdentityObserver::~tTJSObjectIdentityObserver() { Detach(); }

    bool tTJSObjectIdentityObserver::Attach(tTJSDispatch *owner) noexcept {
        if(!owner || owner->IdentityClosed) return false;
        if(Owner == owner) return true;
        Detach();
        Owner = owner;
        Next = owner->IdentityObservers;
        if(Next) Next->Previous = this;
        owner->IdentityObservers = this;
        return true;
    }

    void tTJSObjectIdentityObserver::Detach() noexcept {
        if(!Owner) return;
        if(Previous) Previous->Next = Next;
        else Owner->IdentityObservers = Next;
        if(Next) Next->Previous = Previous;
        Owner = nullptr;
        Previous = Next = nullptr;
    }

    void tTJSDispatch::CloseIdentityObservers() noexcept {
        // Every token sees closed before the first signal. A signal can remove
        // any remaining record; reload the intrusive head after each callback.
        IdentityClosed = true;
        while(IdentityObservers) {
            auto *observer = IdentityObservers;
            auto notify = observer->Notify;
            auto *context = observer->Context;
            observer->Detach();
            if(notify) notify(context);
        }
    }

    tTJSDispatch::tTJSDispatch() {
        ++LiveDispatchObjects;
        BeforeDestructionCalled = false;
        RefCount = 1;
#ifdef TVP_IN_PLUGIN_STUB // TVP plug-in support
        TVPPluginGlobalRefCount++;
#endif
    }

    //---------------------------------------------------------------------------
    tTJSDispatch::~tTJSDispatch() {
        CloseIdentityObservers();
        --LiveDispatchObjects;
        // Also handles a native method/property constructor that failed after
        // debug registration, before its derived destructor could run.
        if(TJSObjectHashMapEnabled()) TJSRemoveObjectHashRecord(this);
        if(!BeforeDestructionCalled) {
            BeforeDestructionCalled = true;
            BeforeDestruction();
        }
    }

    //---------------------------------------------------------------------------
    tjs_uint tTJSDispatch::AddRef() {
#ifdef TVP_IN_PLUGIN_STUB // TVP plug-in support
        TVPPluginGlobalRefCount++;
#endif
        return ++RefCount;
    }

    //---------------------------------------------------------------------------
    tjs_uint tTJSDispatch::Release() {
#ifdef TVP_IN_PLUGIN_STUB // TVP plug-in support
        TVPPluginGlobalRefCount--;
#endif
        if(RefCount != 1) return --RefCount;
        if(DestructionDepth >= 32) {
#ifdef TVP_IN_PLUGIN_STUB
            ++TVPPluginGlobalRefCount; // the pending queue now owns this reference
#endif
            if(DestructionTail) DestructionTail->NextDestruction = this;
            else DestructionHead = this;
            DestructionTail = this;
            ++PendingDestructions;
            ++QueuedDestructions;
            return 0;
        }
        krkr::CleanupErrors cleanup;
        std::exception_ptr primary;
        ++DestructionDepth;
        PeakDestructionDepth = std::max(PeakDestructionDepth, DestructionDepth);
        if(!BeforeDestructionCalled) {
            BeforeDestructionCalled = true;
            try { BeforeDestruction(); }
            catch(...) { primary = std::current_exception(); }
        }
        // Release always consumes its reference, including when a finalizer
        // throws. A finalizer can resurrect the object by adding a new owner.
        const auto remaining = RefCount - 1;
        if(primary) cleanup.suppress();
        if(!remaining) {
            // BeforeDestruction may resurrect this object. Do not close at its
            // entry or while a deferred release still owns the final reference.
            CloseIdentityObservers();
            delete this;
        }
        else RefCount = remaining;
        --DestructionDepth;
        if(!DestructionDepth && !DrainingDestructions) {
            DrainingDestructions = true;
            while(DestructionHead) {
                auto* pending = DestructionHead;
                DestructionHead = pending->NextDestruction;
                pending->NextDestruction = nullptr;
                if(!DestructionHead) DestructionTail = nullptr;
                --PendingDestructions;
                try { pending->Release(); }
                catch(...) { if(!primary) primary = std::current_exception(); }
            }
            DrainingDestructions = false;
        }
        if(primary) { cleanup.suppress(); std::rethrow_exception(primary); }
        cleanup.rethrow();
        return remaining;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::FuncCallByNum(tjs_uint32 flag, tjs_int num,
                                          tTJSVariant *result,
                                          tjs_int numparams,
                                          tTJSVariant **param,
                                          iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return FuncCall(flag, buf, nullptr, result, numparams, param, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::PropGetByNum(tjs_uint32 flag, tjs_int num,
                                         tTJSVariant *result,
                                         iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return PropGet(flag, buf, nullptr, result, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::PropSetByNum(tjs_uint32 flag, tjs_int num,
                                         const tTJSVariant *param,
                                         iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return PropSet(flag, buf, nullptr, param, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::GetCountByNum(tjs_int *result, tjs_int num,
                                          iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return GetCount(result, buf, nullptr, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::DeleteMemberByNum(tjs_uint32 flag, tjs_int num,
                                              iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return DeleteMember(flag, buf, nullptr, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::InvalidateByNum(tjs_uint32 flag, tjs_int num,
                                            iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return Invalidate(flag, buf, nullptr, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::IsValidByNum(tjs_uint32 flag, tjs_int num,
                                         iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return IsValid(flag, buf, nullptr, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::CreateNewByNum(tjs_uint32 flag, tjs_int num,
                                           iTJSDispatch2 **result,
                                           tjs_int numparams,
                                           tTJSVariant **param,
                                           iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return CreateNew(flag, buf, nullptr, result, numparams, param, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::IsInstanceOfByNum(tjs_uint32 flag, tjs_int num,
                                              const tjs_char *classname,
                                              iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return IsInstanceOf(flag, buf, nullptr, classname, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::OperationByNum(tjs_uint32 flag, tjs_int num,
                                           tTJSVariant *result,
                                           const tTJSVariant *param,
                                           iTJSDispatch2 *objthis) {
        tjs_char buf[34];
        TJS_int_to_str(num, buf);
        return Operation(flag, buf, nullptr, result, param, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSDispatch::Operation(tjs_uint32 flag,
                                      const tjs_char *membername,
                                      tjs_uint32 *hint, tTJSVariant *result,
                                      const tTJSVariant *param,
                                      iTJSDispatch2 *objthis) {
        tjs_uint32 op = flag & TJS_OP_MASK;

        if(op != TJS_OP_INC && op != TJS_OP_DEC && param == nullptr)
            return TJS_E_INVALIDPARAM;

        if(op < TJS_OP_MIN || op > TJS_OP_MAX)
            return TJS_E_INVALIDPARAM;

        tTJSVariant tmp;
        tjs_error hr;
        hr = PropGet(0, membername, hint, &tmp, objthis);
        if(TJS_FAILED(hr))
            return hr;

        TJSDoVariantOperation(op, tmp, param);

        hr = PropSet(0, membername, hint, &tmp, objthis);
        if(TJS_FAILED(hr))
            return hr;

        if(result)
            result->CopyRef(tmp);

        return TJS_S_OK;
    }
    //---------------------------------------------------------------------------
    /*C]*/

    //---------------------------------------------------------------------------
    // property object to get/set missing member
    //---------------------------------------------------------------------------
    class tTJSSimpleGetSetProperty : public tTJSDispatch {
    private:
        tTJSVariant &Value;

    public:
        tTJSSimpleGetSetProperty(tTJSVariant &value) :
            tTJSDispatch(), Value(value) {};

        tjs_error PropGet(tjs_uint32 flag, const tjs_char *membername,
                          tjs_uint32 *hint, tTJSVariant *result,
                          iTJSDispatch2 *objthis) override {
            if(membername)
                return TJS_E_MEMBERNOTFOUND;
            if(result)
                *result = Value;
            return TJS_S_OK;
        }

        tjs_error PropSet(tjs_uint32 flag, const tjs_char *membername,
                          tjs_uint32 *hint, const tTJSVariant *param,
                          iTJSDispatch2 *objthis) override {
            if(membername)
                return TJS_E_MEMBERNOTFOUND;
            Value = *param;
            return TJS_S_OK;
        }

        tjs_error PropSetByVS(tjs_uint32 flag, tTJSVariantString *membername,
                              const tTJSVariant *param,
                              iTJSDispatch2 *objthis) override {
            if(membername)
                return TJS_E_MEMBERNOTFOUND;
            Value = *param;
            return TJS_S_OK;
        }
    };
    //---------------------------------------------------------------------------

    //---------------------------------------------------------------------------
    // magic number for rebuilding hash
    //---------------------------------------------------------------------------
    static tjs_uint TJSGlobalRebuildHashMagic = 0;

    void TJSDoRehash() { TJSGlobalRebuildHashMagic++; }
    //---------------------------------------------------------------------------

    //---------------------------------------------------------------------------
    // tTJSCustomObject
    //---------------------------------------------------------------------------
    tjs_int TJSObjectHashBitsLimit = 32;
    static ttstr FinalizeName;
    static ttstr MissingName;

    //---------------------------------------------------------------------------
    tTJSObjectObserver::tTJSObjectObserver(void (*notify)(void *) noexcept,
                                         void *context) noexcept :
        Notify(notify), Context(context) {}

    tTJSObjectObserver::~tTJSObjectObserver() { Detach(); }

    bool tTJSObjectObserver::Attach(tTJSCustomObject *owner) noexcept {
        if(!owner || owner->IsInvalidated || owner->ObserversClosed)
            return false;
        if(Owner == owner)
            return true;
        Detach();
        Owner = owner;
        Next = owner->Observers;
        if(Next)
            Next->Previous = this;
        owner->Observers = this;
        return true;
    }

    void tTJSObjectObserver::Detach() noexcept {
        if(!Owner)
            return;
        if(Previous)
            Previous->Next = Next;
        else
            Owner->Observers = Next;
        if(Next)
            Next->Previous = Previous;
        Owner = nullptr;
        Previous = Next = nullptr;
    }

    void tTJSCustomObject::NotifyObservers() noexcept {
        // Close before notifying: a callback cannot reattach to this object
        // and keep the drain alive. Its native resources remain invalidated
        // even if subsequent member deletion throws and _Finalize is retried.
        ObserversClosed = true;
        while(Observers) {
            auto *observer = Observers;
            auto notify = observer->Notify;
            auto *context = observer->Context;
            observer->Detach();
            // The callback can delete this observer or any later entry. Read
            // the object's current head again; never touch observer afterward.
            if(notify)
                notify(context);
        }
    }

    //---------------------------------------------------------------------------
    void tTJSCustomObject::tTJSSymbolData::ReShare() {
        // search shared string map using TJSMapGlobalStringMap,
        // and share the name string (if it can)
        if(Name) {
            ttstr name(Name);
            Name->Release(), Name = nullptr;
            name = TJSMapGlobalStringMap(name);
            Name = name.AsVariantStringNoAddRef();
            Name->AddRef();
        }
    }
    //---------------------------------------------------------------------------

    //---------------------------------------------------------------------------
    // memusage=low puts even the global namespace and large KAG classes
    // in a single bucket. Enumeration exposes the order of that chain, so
    // neither rehashing nor returning a hit without promotion is equivalent.
    // These optional hints never own a symbol or its value. A clear bit
    // excludes a chain hit; a set bit and a predecessor are only hints.
    struct tTJSCustomObject::tChainHints {
        tjs_uint32 Present[32] = {};
        tTJSSymbolData *Previous[64] = {};

        tChainHints() noexcept { ++LiveChainHints; }
        ~tChainHints() { --LiveChainHints; }
        bool MayContain(tjs_uint32 hash) const {
            return (Present[(hash >> 5) & 31] & (1u << (hash & 31))) != 0;
        }
        void Remember(tTJSSymbolData *prev) {
            const auto *data = prev->Next;
            if(!data) return;
            const auto hash = data->Hash;
            Present[(hash >> 5) & 31] |= 1u << (hash & 31);
            Previous[hash & 63] = prev;
        }
        void Forget(tTJSSymbolData *removed) {
            // Another member may share its bit. Leave the bit set until
            // clear, but drop all links to the node before releasing a value.
            for(auto &prev : Previous)
                if(prev == removed) prev = nullptr;
        }
    };

    void tTJSCustomObject::AddedSymbol(tTJSSymbolData *data) noexcept {
        ++Count;
        if(HashSize != 1) return;
        if(ChainHints) {
            if(data != Symbols) {
                ChainHints->Remember(data);
                ChainHints->Remember(Symbols);
            }
        } else if(Count == 64 && TJSObjectHashBitsLimit == 0) {
            ChainHints.reset(new(std::nothrow) tChainHints);
            if(ChainHints)
                for(auto *prev = Symbols; prev->Next; prev = prev->Next)
                    ChainHints->Remember(prev);
        }
    }

    tTJSCustomObject::tTJSCustomObject(tjs_int hashbits) {
        Count = 0;
        RebuildHashMagic = TJSGlobalRebuildHashMagic;
        if(hashbits > TJSObjectHashBitsLimit)
            hashbits = TJSObjectHashBitsLimit;
        HashSize = (1 << hashbits);
        HashMask = HashSize - 1;
        auto ownedSymbols = std::make_unique<tTJSSymbolData[]>(HashSize);
        Symbols = ownedSymbols.get();
        memset(Symbols, 0, sizeof(tTJSSymbolData) * HashSize);
        IsInvalidated = false;
        IsInvalidating = false;
        CallFinalize = true;
        CallMissing = false;
        ProsessingMissing = false;
        if(FinalizeName.IsEmpty()) {
            // first time; initialize 'finalize' name and 'missing'
            // name
            static ttstr _finalize = TJSMapGlobalStringMap(TJS_W("finalize"));
            static ttstr _missing = TJSMapGlobalStringMap(TJS_W("missing"));
            FinalizeName = _finalize;
            MissingName = _missing;
        }
        finalize_name = FinalizeName;
        missing_name = MissingName;
        for(int &ClassID : ClassIDs)
            ClassID = (tjs_int32)-1;
        if(TJSObjectHashMapEnabled()) TJSAddObjectHashRecord(this);
        ownedSymbols.release();
    }

    //---------------------------------------------------------------------------
    tTJSCustomObject::~tTJSCustomObject() {
        CloseIdentityObservers();
        // An implicit finalizer or partially constructed object's cleanup may
        // have failed before the normal invalidation boundary. Actual deletion
        // must revoke every remaining observation, including during shutdown.
        NotifyObservers();
        // A throwing finalizer can leave members behind. At actual destruction
        // the object cannot accept new members, and every stored reference must
        // be released even if another object's finalizer also fails.
        IsInvalidated = true;
        ChainHints.reset();
        for(tjs_int i = 0; i < HashSize; ++i) {
            auto clear = [this](tTJSSymbolData* data) {
                if(!(data->SymFlags & TJS_SYMBOL_USING)) return;
                auto& value = *reinterpret_cast<tTJSVariant*>(&data->Value);
                CheckObjectClosureRemove(value);
                try { value.Clear(); }
                catch(...) { krkr::deferCleanupError(std::current_exception()); }
                data->PostClear();
            };
            auto* child = Symbols[i].Next;
            Symbols[i].Next = nullptr;
            clear(Symbols + i);
            while(child) {
                auto* next = child->Next;
                clear(child);
                delete child;
                child = next;
            }
        }
        Count = 0;
        // The native-instance container is a fixed four-slot array.  Native
        // instances are destructed in the reverse of registration/search
        // order (slot 3 down to slot 0); duplicate class IDs are possible.
        for(tjs_int i = TJS_MAX_NATIVE_CLASS - 1; i >= 0; i--) {
            if(ClassIDs[i] != -1) {
                if(ClassInstances[i]) {
                    try { ClassInstances[i]->Destruct(); }
                    catch(...) { krkr::deferCleanupError(std::current_exception()); }
                }
            }
        }
        delete[] Symbols;
        if(TJSObjectHashMapEnabled())
            TJSRemoveObjectHashRecord(this);
    }

    //---------------------------------------------------------------------------
    void tTJSCustomObject::_Finalize() {
        if(IsInvalidating)
            return; // suppress only recursive invalidation
        // IsInvalidated remains false throughout the virtual Finalize call.
        // Native-instance callbacks can therefore still dispatch ordinary
        // methods on this object; only a nested _Finalize is absorbed.  The
        // catch path must clear this guard before propagating the exception.
        IsInvalidating = true;
        try {
            if(!IsInvalidated) {
                Finalize();
                IsInvalidated = true;
            }
        } catch(...) {
            IsInvalidating = false;
            throw;
        }
        IsInvalidating = false;
    }

    //---------------------------------------------------------------------------
    void tTJSCustomObject::Finalize() {
        // call this object's "finalize"
        if(CallFinalize && !krkr_vm_is_shutting_down()) {
            FuncCall(0, finalize_name.c_str(), finalize_name.GetHint(), nullptr,
                     0, nullptr, this);
        }

        // Match destruction order: later slots are invalidated first.
        for(tjs_int i = TJS_MAX_NATIVE_CLASS - 1; i >= 0; i--) {
            if(ClassIDs[i] != -1) {
                if(ClassInstances[i])
                    ClassInstances[i]->Invalidate();
            }
        }
        // Member deletion is deliberately after every native Invalidate, so
        // script dispatches retained by native code remain present throughout
        // native destructor callbacks.
        // A throwing script finalizer preserves observers for explicit retry.
        // Successful script/native invalidation revokes them before members
        // are removed, independently of any overridden script finalize method.
        NotifyObservers();
        DeleteAllMembers();
    }

    //---------------------------------------------------------------------------
    void tTJSCustomObject::BeforeDestruction() {
        if(TJSObjectHashMapEnabled())
            TJSSetObjectHashFlag(this, TJS_OHMF_DELETING, TJS_OHMF_SET);
        _Finalize();
    }

    //---------------------------------------------------------------------------
    bool tTJSCustomObject::CallGetMissing(const tjs_char *name,
                                          tTJSVariant &result) {
        // call 'missing' method for PopGet
        if(ProsessingMissing)
            return false;
        ProsessingMissing = true;
        bool res = false;
        try {
            tTJSVariant val;
            tTJSSimpleGetSetProperty *prop = new tTJSSimpleGetSetProperty(val);
            try {
                tTJSVariant args[3];
                args[0] = (tjs_int) false; // false: get
                args[1] = name; // member name
                args[2] = prop;
                tTJSVariant *pargs[3] = { args + 0, args + 1, args + 2 };
                tTJSVariant funcresult;
                tjs_error er =
                    FuncCall(0, missing_name.c_str(), missing_name.GetHint(),
                             &funcresult, 3, pargs, this);
                if(TJS_FAILED(er)) {
                    res = false;
                } else {
                    res = 0 != (tjs_int)funcresult;
                    result = val;
                }
            } catch(...) {
                prop->Release();
                throw;
            }
            prop->Release();
        } catch(...) {
            ProsessingMissing = false;
            throw;
        }
        ProsessingMissing = false;
        return res;
    }

    //---------------------------------------------------------------------------
    bool tTJSCustomObject::CallSetMissing(const tjs_char *name,
                                          const tTJSVariant &value) {
        // call 'missing' method for PopSet
        if(ProsessingMissing)
            return false;
        ProsessingMissing = true;
        bool res = false;
        try {
            tTJSVariant val(value);
            tTJSSimpleGetSetProperty *prop = new tTJSSimpleGetSetProperty(val);
            try {
                tTJSVariant args[3];
                args[0] = (tjs_int) true; // true: set
                args[1] = name; // member name
                args[2] = prop;
                tTJSVariant *pargs[3] = { args + 0, args + 1, args + 2 };
                tTJSVariant funcresult;
                tjs_error er =
                    FuncCall(0, missing_name.c_str(), missing_name.GetHint(),
                             &funcresult, 3, pargs, this);
                if(TJS_FAILED(er)) {
                    res = false;
                } else {
                    res = 0 != (tjs_int)funcresult;
                }
            } catch(...) {
                prop->Release();
                throw;
            }
            prop->Release();
        } catch(...) {
            ProsessingMissing = false;
            throw;
        }
        ProsessingMissing = false;
        return res;
    }

    //---------------------------------------------------------------------------
    tTJSCustomObject::tTJSSymbolData *
    tTJSCustomObject::Add(const tjs_char *name, tjs_uint32 *hint) {
        // add a data element named "name".
        // return existing element if the element named "name" is
        // already alive.

        if(name == nullptr) {
            return nullptr;
        }

        tTJSSymbolData *data;
        data = Find(name, hint);
        if(data) {
            // the element is already alive
            return data;
        }

        tjs_uint32 hash;
        if(hint && *hint)
            hash = *hint; // hint must be hash because of previous
                          // calling of "Find"
        else
            hash = tTJSHashFunc<tjs_char *>::Make(name);

        tTJSSymbolData *lv1 = Symbols + (hash & HashMask);

        if((lv1->SymFlags & TJS_SYMBOL_USING)) {
            // lv1 is using
            // make a chain and insert it after lv1

            data = new tTJSSymbolData;

            data->SelfClear();

            data->Next = lv1->Next;
            lv1->Next = data;

            data->SetName(name, hash);
            data->SymFlags |= TJS_SYMBOL_USING;
        } else {
            // lv1 is unused
            if(!(lv1->SymFlags & TJS_SYMBOL_INIT)) {
                lv1->SelfClear();
            }

            lv1->SetName(name, hash);
            lv1->SymFlags |= TJS_SYMBOL_USING;
            data = lv1;
        }

        AddedSymbol(data);

        return data;
    }

    //---------------------------------------------------------------------------
    tTJSCustomObject::tTJSSymbolData *
    tTJSCustomObject::Add(tTJSVariantString *name) {
        // tTJSVariantString version of above

        if(name == nullptr) {
            return nullptr;
        }

        tTJSSymbolData *data;
        data = Find((const tjs_char *)(*name), name->GetHint());
        if(data) {
            // the element is already alive
            return data;
        }

        tjs_uint32 hash;
        if(*(name->GetHint()))
            hash = *(name->GetHint()); // hint must be hash because of
                                       // previous calling of "Find"
        else
            hash = tTJSHashFunc<tjs_char *>::Make((const tjs_char *)(*name));

        tTJSSymbolData *lv1 = Symbols + (hash & HashMask);

        if((lv1->SymFlags & TJS_SYMBOL_USING)) {
            // lv1 is using
            // make a chain and insert it after lv1

            data = new tTJSSymbolData;

            data->SelfClear();

            data->Next = lv1->Next;
            lv1->Next = data;

            data->SetName(name, hash);
            data->SymFlags |= TJS_SYMBOL_USING;
        } else {
            // lv1 is unused
            if(!(lv1->SymFlags & TJS_SYMBOL_INIT)) {
                lv1->SelfClear();
            }

            lv1->SetName(name, hash);
            lv1->SymFlags |= TJS_SYMBOL_USING;
            data = lv1;
        }

        AddedSymbol(data);

        return data;
    }

    //---------------------------------------------------------------------------
    tTJSCustomObject::tTJSSymbolData *
    tTJSCustomObject::AddTo(tTJSVariantString *name, tTJSSymbolData *newdata,
                            tjs_int newhashmask) {
        // similar to Add, except for adding member to new hash space.
        if(name == nullptr) {
            return nullptr;
        }

        // at this point, the member must not exist in destination
        // hash space

        tjs_uint32 hash;
        hash = tTJSHashFunc<tjs_char *>::Make((const tjs_char *)(*name));

        tTJSSymbolData *lv1 = newdata + (hash & newhashmask);
        tTJSSymbolData *data;

        if((lv1->SymFlags & TJS_SYMBOL_USING)) {
            // lv1 is using
            // make a chain and insert it after lv1

            data = new tTJSSymbolData;

            data->SelfClear();

            data->Next = lv1->Next;
            lv1->Next = data;

            data->SetName(name, hash);
            data->SymFlags |= TJS_SYMBOL_USING;
        } else {
            // lv1 is unused
            if(!(lv1->SymFlags & TJS_SYMBOL_INIT)) {
                lv1->SelfClear();
            }

            lv1->SetName(name, hash);
            lv1->SymFlags |= TJS_SYMBOL_USING;
            data = lv1;
        }

        // count is not incremented

        return data;
    }
//---------------------------------------------------------------------------
#define GetValue(x) (*((tTJSVariant *)(&(x->Value))))

    //---------------------------------------------------------------------------
    void tTJSCustomObject::RebuildHash() { RebuildHash(Count); }

    //---------------------------------------------------------------------------
    void tTJSCustomObject::RebuildHash(tjs_int requestcount) {
        // rebuild hash table
        RebuildHashMagic = TJSGlobalRebuildHashMagic;

        // decide new hash table size

        tjs_int r, v = requestcount;
        if(v & 0xffff0000)
            r = 16, v >>= 16;
        else
            r = 0;
        if(v & 0xff00)
            r += 8, v >>= 8;
        if(v & 0xf0)
            r += 4, v >>= 4;
        v <<= 1;
        tjs_int newhashbits = r + ((0xffffaa50 >> v) & 0x03) + 2;
        if(newhashbits > TJSObjectHashBitsLimit)
            newhashbits = TJSObjectHashBitsLimit;
        tjs_int newhashsize = (1 << newhashbits);

        if(newhashsize == HashSize)
            return;

        tjs_int newhashmask = newhashsize - 1;
        tjs_int orgcount = Count;

        // allocate new hash space
        tTJSSymbolData *newsymbols = new tTJSSymbolData[newhashsize];

        // enumerate current symbol and push to new hash space

        try {
            memset(newsymbols, 0, sizeof(tTJSSymbolData) * newhashsize);
            // tjs_int i;
            tTJSSymbolData *lv1 = Symbols;
            tTJSSymbolData *lv1lim = lv1 + HashSize;
            for(; lv1 < lv1lim; lv1++) {
                tTJSSymbolData *d = lv1->Next;
                while(d) {
                    tTJSSymbolData *nextd = d->Next;
                    if(d->SymFlags & TJS_SYMBOL_USING) {
                        //					d->ReShare();
                        tTJSSymbolData *data =
                            AddTo(d->Name, newsymbols, newhashmask);
                        if(data) {
                            GetValue(data).CopyRef(
                                *(tTJSVariant *)(&(d->Value)));
                            data->SymFlags &=
                                ~(TJS_SYMBOL_HIDDEN | TJS_SYMBOL_STATIC);
                            data->SymFlags |= d->SymFlags &
                                (TJS_SYMBOL_HIDDEN | TJS_SYMBOL_STATIC);
                            CheckObjectClosureAdd(GetValue(data));
                        }
                    }
                    d = nextd;
                }

                if(lv1->SymFlags & TJS_SYMBOL_USING) {
                    //				lv1->ReShare();
                    tTJSSymbolData *data =
                        AddTo(lv1->Name, newsymbols, newhashmask);
                    if(data) {
                        GetValue(data).CopyRef(*(tTJSVariant *)(&(lv1->Value)));
                        data->SymFlags &=
                            ~(TJS_SYMBOL_HIDDEN | TJS_SYMBOL_STATIC);
                        data->SymFlags |= lv1->SymFlags &
                            (TJS_SYMBOL_HIDDEN | TJS_SYMBOL_STATIC);
                        CheckObjectClosureAdd(GetValue(data));
                    }
                }
            }
        } catch(...) {
            // recover
            tjs_int _HashMask = HashMask;
            tjs_int _HashSize = HashSize;
            tTJSSymbolData *_Symbols = Symbols;

            Symbols = newsymbols;
            HashSize = newhashsize;
            HashMask = newhashmask;

            DeleteAllMembers();
            delete[] Symbols;

            HashMask = _HashMask;
            HashSize = _HashSize;
            Symbols = _Symbols;
            Count = orgcount;

            throw;
        }

        // delete all current members
        DeleteAllMembers();
        delete[] Symbols;

        // assign new members
        Symbols = newsymbols;
        HashSize = newhashsize;
        HashMask = newhashmask;
        Count = orgcount;
    }

    //---------------------------------------------------------------------------
    bool tTJSCustomObject::DeleteByName(const tjs_char *name,
                                        tjs_uint32 *hint) {
        // TODO: utilize hint
        // find an element named "name" and deletes it
        tjs_uint32 hash = tTJSHashFunc<tjs_char *>::Make(name);
        tTJSSymbolData *lv1 = Symbols + (hash & HashMask);

        if(!(lv1->SymFlags & TJS_SYMBOL_USING) && lv1->Next == nullptr)
            return false; // not found

        if((lv1->SymFlags & TJS_SYMBOL_USING) && lv1->NameMatch(name)) {
            // mark the element place as "unused"
            CheckObjectClosureRemove(*(tTJSVariant *)(&(lv1->Value)));
            lv1->PostClear();
            Count--;
            return true;
        }

        // chain processing
        tTJSSymbolData *d = lv1->Next;
        tTJSSymbolData *prevd = lv1;
        while(d) {
            if((d->SymFlags & TJS_SYMBOL_USING) && d->Hash == hash) {
                if(d->NameMatch(name)) {
                    // sever from the chain
                    prevd->Next = d->Next;
                    if(ChainHints) {
                        ChainHints->Forget(d);
                        if(Count <= 32) ChainHints.reset();
                    }
                    CheckObjectClosureRemove(*(tTJSVariant *)(&(d->Value)));
                    d->Destory();

                    delete d;

                    Count--;
                    return true;
                }
            }
            prevd = d;
            d = d->Next;
        }

        return false;
    }

    //---------------------------------------------------------------------------
    void tTJSCustomObject::DeleteAllMembers() {
        KrkrCompilerScope cleanupPhase(11);
        ChainHints.reset();
        // delete all members
        if(Count <= 10)
            return _DeleteAllMembers();

        std::vector<iTJSDispatch2 *> vector;
        // Reserve before taking any additional references or modifying members.
        vector.reserve(static_cast<std::size_t>(Count) * 2);
        try {
            tTJSSymbolData *lv1, *lv1lim;

            // list all members up that hold object
            lv1 = Symbols;
            lv1lim = lv1 + HashSize;
            for(; lv1 < lv1lim; lv1++) {
                tTJSSymbolData *d = lv1->Next;
                while(d) {
                    tTJSSymbolData *nextd = d->Next;
                    if(d->SymFlags & TJS_SYMBOL_USING) {
                        if(((tTJSVariant *)(&(d->Value)))->Type() ==
                           tvtObject) {
                            CheckObjectClosureRemove(
                                *(tTJSVariant *)(&(d->Value)));
                            tTJSVariantClosure clo =
                                ((tTJSVariant *)(&(d->Value)))
                                    ->AsObjectClosureNoAddRef();
                            clo.AddRef();
                            if(clo.Object)
                                vector.push_back(clo.Object);
                            if(clo.ObjThis)
                                vector.push_back(clo.ObjThis);
                            ((tTJSVariant *)(&(d->Value)))->Clear();
                        }
                    }
                    d = nextd;
                }

                if(lv1->SymFlags & TJS_SYMBOL_USING) {
                    if(((tTJSVariant *)(&(lv1->Value)))->Type() == tvtObject) {
                        CheckObjectClosureRemove(
                            *(tTJSVariant *)(&(lv1->Value)));
                        tTJSVariantClosure clo =
                            ((tTJSVariant *)(&(lv1->Value)))
                                ->AsObjectClosureNoAddRef();
                        clo.AddRef();
                        if(clo.Object)
                            vector.push_back(clo.Object);
                        if(clo.ObjThis)
                            vector.push_back(clo.ObjThis);
                        ((tTJSVariant *)(&(lv1->Value)))->Clear();
                    }
                }
            }

            // delete all members
            lv1 = Symbols;
            lv1lim = lv1 + HashSize;
            for(; lv1 < lv1lim; lv1++) {
                tTJSSymbolData *d = lv1->Next;
                while(d) {
                    tTJSSymbolData *nextd = d->Next;
                    if(d->SymFlags & TJS_SYMBOL_USING) {
                        d->Destory();
                    }

                    delete d;

                    d = nextd;
                }

                if(lv1->SymFlags & TJS_SYMBOL_USING) {
                    lv1->PostClear();
                }

                lv1->Next = nullptr;
            }

            Count = 0;
        } catch(...) {
            auto primary = std::current_exception();
            krkr::CleanupErrors secondary;
            secondary.suppress();
            try { krkr::releaseAll(vector.data(), vector.size()); } catch(...) {}
            std::rethrow_exception(primary);
        }

        // release all objects
        krkr::releaseAll(vector.data(), vector.size());
    }

    //---------------------------------------------------------------------------
    void tTJSCustomObject::_DeleteAllMembers() {
        iTJSDispatch2 *dsps[20];
        tjs_int num_dsps = 0;

        try {
            tTJSSymbolData *lv1, *lv1lim;

            // list all members up that hold object
            lv1 = Symbols;
            lv1lim = lv1 + HashSize;
            for(; lv1 < lv1lim; lv1++) {
                tTJSSymbolData *d = lv1->Next;
                while(d) {
                    tTJSSymbolData *nextd = d->Next;
                    if(d->SymFlags & TJS_SYMBOL_USING) {
                        if(((tTJSVariant *)(&(d->Value)))->Type() ==
                           tvtObject) {
                            CheckObjectClosureRemove(
                                *(tTJSVariant *)(&(d->Value)));
                            tTJSVariantClosure clo =
                                ((tTJSVariant *)(&(d->Value)))
                                    ->AsObjectClosureNoAddRef();
                            clo.AddRef();
                            if(clo.Object)
                                dsps[num_dsps++] = clo.Object;
                            if(clo.ObjThis)
                                dsps[num_dsps++] = clo.ObjThis;
                            ((tTJSVariant *)(&(d->Value)))->Clear();
                        }
                    }
                    d = nextd;
                }

                if(lv1->SymFlags & TJS_SYMBOL_USING) {
                    if(((tTJSVariant *)(&(lv1->Value)))->Type() == tvtObject) {
                        CheckObjectClosureRemove(
                            *(tTJSVariant *)(&(lv1->Value)));
                        tTJSVariantClosure clo =
                            ((tTJSVariant *)(&(lv1->Value)))
                                ->AsObjectClosureNoAddRef();
                        clo.AddRef();
                        if(clo.Object)
                            dsps[num_dsps++] = clo.Object;
                        if(clo.ObjThis)
                            dsps[num_dsps++] = clo.ObjThis;
                        ((tTJSVariant *)(&(lv1->Value)))->Clear();
                    }
                }
            }

            // delete all members
            lv1 = Symbols;
            lv1lim = lv1 + HashSize;
            for(; lv1 < lv1lim; lv1++) {
                tTJSSymbolData *d = lv1->Next;
                while(d) {
                    tTJSSymbolData *nextd = d->Next;
                    if(d->SymFlags & TJS_SYMBOL_USING) {
                        d->Destory();
                    }

                    delete d;

                    d = nextd;
                }

                if(lv1->SymFlags & TJS_SYMBOL_USING) {
                    lv1->PostClear();
                }

                lv1->Next = nullptr;
            }

            Count = 0;
        } catch(...) {
            auto primary = std::current_exception();
            krkr::CleanupErrors secondary;
            secondary.suppress();
            try { krkr::releaseAll(dsps, num_dsps); } catch(...) {}
            std::rethrow_exception(primary);
        }

        // release all objects
        krkr::releaseAll(dsps, num_dsps);
    }

    //---------------------------------------------------------------------------
    tTJSCustomObject::tTJSSymbolData *
    tTJSCustomObject::Find(const tjs_char *name, tjs_uint32 *hint) {
        if(!name) return nullptr;
        if(hint && *hint) {
            if(auto *data = FindByHash(name, *hint)) return data;
        }
        const auto hash = tTJSHashFunc<tjs_char *>::Make(name);
        if(hint) {
            if(*hint == hash) return nullptr; // already searched this chain
            *hint = hash;
        }
        return FindByHash(name, hash);
    }

    tTJSCustomObject::tTJSSymbolData *
    tTJSCustomObject::FindByHash(const tjs_char *name, tjs_uint32 hash) {
        auto *base = Symbols + (hash & HashMask);
        auto *hints = ChainHints.get();
        if(base->Next && (!hints || hints->MayContain(hash))) {
            const auto matches = [name, hash](tTJSSymbolData *data) {
                return data->Hash == hash && (data->SymFlags & TJS_SYMBOL_USING) &&
                       data->NameMatch(name);
            };
            auto *prev = hints ? hints->Previous[hash & 63] : nullptr;
            // A promotion or an insertion may have changed prev->Next.
            // NameMatch also checks equal hashes with different spellings.
            if(prev && prev->Next && matches(prev->Next)) {
                ++ChainHits;
            } else {
                prev = base;
                while(prev->Next && !matches(prev->Next)) prev = prev->Next;
            }
            if(auto *data = prev->Next) {
                // Original cnt > 2 rule: only the fourth and later links
                // move to the front. Apply it on a cached lookup as well.
                if(prev != base && prev != base->Next && prev != base->Next->Next) {
                    prev->Next = data->Next;
                    data->Next = base->Next;
                    base->Next = data;
                    if(hints) {
                        hints->Remember(prev);
                        hints->Remember(data);
                    }
                    prev = base;
                }
                if(hints) hints->Remember(prev);
                return data;
            }
        } else if(hints && base->Next) ++ChainMissesSkipped;
        // The fixed slot is searched last and is never promoted.
        if(base->Hash == hash && (base->SymFlags & TJS_SYMBOL_USING) &&
           base->NameMatch(name)) return base;
        return nullptr;
    }

    //---------------------------------------------------------------------------
    bool tTJSCustomObject::CallEnumCallbackForData(
        tjs_uint32 flags, tTJSVariant **params, tTJSVariantClosure &callback,
        iTJSDispatch2 *objthis, const tTJSCustomObject::tTJSSymbolData *data) {
        tjs_uint32 newflags = 0;
        if(data->SymFlags & TJS_SYMBOL_HIDDEN)
            newflags |= TJS_HIDDENMEMBER;
        if(data->SymFlags & TJS_SYMBOL_STATIC)
            newflags |= TJS_STATICMEMBER;

        *params[0] = data->Name;
        *params[1] = (tjs_int)newflags;

        if(!(flags & TJS_ENUM_NO_VALUE)) {
            // get value
            if(TJS_FAILED(TJSDefaultPropGet(flags,
                                            *(tTJSVariant *)(&(data->Value)),
                                            params[2], objthis)))
                return false;
        }

        tTJSVariant res;
        if(TJS_FAILED(callback.FuncCall(0, nullptr, nullptr, &res,
                                        (flags & TJS_ENUM_NO_VALUE) ? 2 : 3,
                                        params, nullptr)))
            return false;
        return 0 != (tjs_int)(res);
    }

    //---------------------------------------------------------------------------
    void tTJSCustomObject::InternalEnumMembers(tjs_uint32 flags,
                                               tTJSVariantClosure *callback,
                                               iTJSDispatch2 *objthis) {
        // enumlate members by calling callback.
        // note that member changes(delete or insert) through this
        // function is not guaranteed.
        if(!callback)
            return;

        tTJSVariant name;
        tTJSVariant newflags;
        tTJSVariant value;
        tTJSVariant *params[3] = { &name, &newflags, &value };

        const tTJSSymbolData *lv1 = Symbols;
        const tTJSSymbolData *lv1lim = lv1 + HashSize;
        for(; lv1 < lv1lim; lv1++) {
            const tTJSSymbolData *d = lv1->Next;
            while(d) {
                const tTJSSymbolData *nextd = d->Next;

                if(d->SymFlags & TJS_SYMBOL_USING) {
                    if(!CallEnumCallbackForData(flags, params, *callback,
                                                objthis, d))
                        return;
                }
                d = nextd;
            }

            if(lv1->SymFlags & TJS_SYMBOL_USING) {
                if(!CallEnumCallbackForData(flags, params, *callback, objthis,
                                            lv1))
                    return;
            }
        }
    }

    //---------------------------------------------------------------------------
    tjs_int tTJSCustomObject::GetValueInteger(const tjs_char *name,
                                              tjs_uint32 *hint) {
        tTJSSymbolData *data = Find(name, hint);
        if(!data)
            return -1;
        return (tjs_int)data->Value.Integer;
    }

    //---------------------------------------------------------------------------
    tjs_error TJSTryFuncCallViaPropGet(tTJSVariantClosure tvclosure,
                                       tjs_uint32 flag, tTJSVariant *result,
                                       tjs_int numparams, tTJSVariant **param,
                                       iTJSDispatch2 *objthis) {
        // retry using PropGet
        tTJSVariant tmp;
        tvclosure.AddRef();
        tjs_error er;
        try {
            er = tvclosure.Object->PropGet(
                0, nullptr, nullptr, &tmp,
                TJS_SELECT_OBJTHIS(tvclosure, objthis));
        } catch(...) {
            tvclosure.Release();
            throw;
        }
        tvclosure.Release();

        if(TJS_SUCCEEDED(er)) {
            // tmp owns the getter's method and receiver through the call.
            // Borrow them so a script exception also drops both references.
            const auto method = tmp.AsObjectClosureNoAddRef();
            if(!method.Object) return TJS_E_INVALIDTYPE;
            er = method.Object->FuncCall(
                flag, nullptr, nullptr, result, numparams, param,
                TJS_SELECT_OBJTHIS(method, objthis));
        }
        return er;
    }

    //---------------------------------------------------------------------------
    tjs_error TJSDefaultFuncCall(tjs_uint32 flag, tTJSVariant &targ,
                                 tTJSVariant *result, tjs_int numparams,
                                 tTJSVariant **param, iTJSDispatch2 *objthis) {
        if(targ.Type() == tvtObject) {
            tjs_error er = TJS_E_INVALIDTYPE;
            tTJSVariantClosure tvclosure = targ.AsObjectClosure();
            try {
                if(tvclosure.Object) {
                    // bypass
                    er = tvclosure.Object->FuncCall(
                        flag, nullptr, nullptr, result, numparams, param,
                        TJS_SELECT_OBJTHIS(tvclosure, objthis));
                    if(er == TJS_E_INVALIDTYPE) {
                        // retry using PropGet
                        er = TJSTryFuncCallViaPropGet(
                            tvclosure, flag, result, numparams, param, objthis);
                    }
                }
            } catch(...) {
                tvclosure.Release();
                throw;
            }
            tvclosure.Release();
            return er;
        }

        return TJS_E_INVALIDTYPE;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::FuncCall(tjs_uint32 flag,
                                         const tjs_char *membername,
                                         tjs_uint32 *hint, tTJSVariant *result,
                                         tjs_int numparams, tTJSVariant **param,
                                         iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(membername == nullptr) {
            // this function is called as to call a default method,
            // but this object is not a function.
            return TJS_E_INVALIDTYPE; // so returns TJS_E_INVALIDTYPE
        }

        tTJSSymbolData *data = Find(membername, hint);

        if(!data) {
            if(CallMissing) {
                // call 'missing' method
                tTJSVariant value_func;
                if(CallGetMissing(membername, value_func))
                    return TJSDefaultFuncCall(flag, value_func, result,
                                              numparams, param, objthis);
            }

            return TJS_E_MEMBERNOTFOUND; // member not found
        }

        return TJSDefaultFuncCall(flag, GetValue(data), result, numparams,
                                  param, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error TJSDefaultPropGet(tjs_uint32 flag, tTJSVariant &targ,
                                tTJSVariant *result, iTJSDispatch2 *objthis) {
        if(!(flag & TJS_IGNOREPROP)) {
            // if TJS_IGNOREPROP is not specified

            // if member's type is tvtObject, call the object's
            // PropGet with "member=nullptr"
            //  ( default member invocation ). if it is succeeded,
            //  return its return value.
            // if the PropGet's return value is TJS_E_ACCESSDENYED,
            // return as an error, otherwise return the member itself.
            if(targ.Type() == tvtObject) {
                tTJSVariantClosure tvclosure = targ.AsObjectClosure();
                tjs_error hr = TJS_E_NOTIMPL;
                try {
                    if(tvclosure.Object) {
                        hr = tvclosure.Object->PropGet(
                            0, nullptr, nullptr, result,
                            TJS_SELECT_OBJTHIS(tvclosure, objthis));
                    }
                } catch(...) {
                    tvclosure.Release();
                    throw;
                }
                tvclosure.Release();
                if(TJS_SUCCEEDED(hr))
                    return hr;
                if(hr != TJS_E_NOTIMPL && hr != TJS_E_INVALIDTYPE &&
                   hr != TJS_E_INVALIDOBJECT)
                    return hr;
            }
        }

        // return the member itself
        if(!result)
            return TJS_E_INVALIDPARAM;

        result->CopyRef(targ);

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::PropGet(tjs_uint32 flag,
                                        const tjs_char *membername,
                                        tjs_uint32 *hint, tTJSVariant *result,
                                        iTJSDispatch2 *objthis) {
        if(RebuildHashMagic != TJSGlobalRebuildHashMagic) {
            RebuildHash();
        }

        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(membername == nullptr) {
            // this object itself has no information on PropGet with
            // membername == nullptr
            return TJS_E_INVALIDTYPE;
        }

        tTJSSymbolData *data = Find(membername, hint);
        if(!data) {
            if(CallMissing) {
                // call 'missing' method
                tTJSVariant value;
                if(CallGetMissing(membername, value))
                    return TJSDefaultPropGet(flag, value, result, objthis);
            }
        }

        if(!data && flag & TJS_MEMBERENSURE) {
            // create a member when TJS_MEMBERENSURE is specified
            data = Add(membername, hint);
        }

        if(!data)
            return TJS_E_MEMBERNOTFOUND; // not found

        return TJSDefaultPropGet(flag, GetValue(data), result, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error TJSDefaultPropSet(tjs_uint32 flag, tTJSVariant &targ,
                                const tTJSVariant *param,
                                iTJSDispatch2 *objthis) {
        if(!(flag & TJS_IGNOREPROP)) {
            if(targ.Type() == tvtObject) {
                // roughly the same as TJSDefaultPropGet
                tTJSVariantClosure tvclosure = targ.AsObjectClosure();
                tjs_error hr = TJS_E_NOTIMPL;
                try {
                    if(tvclosure.Object) {
                        hr = tvclosure.Object->PropSet(
                            0, nullptr, nullptr, param,
                            TJS_SELECT_OBJTHIS(tvclosure, objthis));
                    }
                } catch(...) {
                    tvclosure.Release();
                    throw;
                }
                tvclosure.Release();
                if(TJS_SUCCEEDED(hr))
                    return hr;
                if(hr != TJS_E_NOTIMPL && hr != TJS_E_INVALIDTYPE &&
                   hr != TJS_E_INVALIDOBJECT)
                    return hr;
            }
        }

        // normal substitution
        if(!param)
            return TJS_E_INVALIDPARAM;

        targ.CopyRef(*param);

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::PropSet(tjs_uint32 flag,
                                        const tjs_char *membername,
                                        tjs_uint32 *hint,
                                        const tTJSVariant *param,
                                        iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(membername == nullptr) {
            // no action is defined with the default member
            return TJS_E_INVALIDTYPE;
        }

        tTJSSymbolData *data;
        if(CallMissing) {
            data = Find(membername, hint);
            if(!data) {
                // call 'missing' method
                if(CallSetMissing(membername, *param))
                    return TJS_S_OK;
            }
        }

        if(flag & TJS_MEMBERENSURE)
            data = Add(membername,
                       hint); // create a member when TJS_MEMBERENSURE
                              // is specified
        else
            data = Find(membername, hint);

        if(!data)
            return TJS_E_MEMBERNOTFOUND; // not found

        if(flag & TJS_HIDDENMEMBER)
            data->SymFlags |= TJS_SYMBOL_HIDDEN;
        else
            data->SymFlags &= ~TJS_SYMBOL_HIDDEN;

        if(flag & TJS_STATICMEMBER)
            data->SymFlags |= TJS_SYMBOL_STATIC;
        else
            data->SymFlags &= ~TJS_SYMBOL_STATIC;

        //-- below is mainly the same as TJSDefaultPropSet

        if(!(flag & TJS_IGNOREPROP)) {
            if(GetValue(data).Type() == tvtObject) {
                tTJSVariantClosure tvclosure =
                    GetValue(data).AsObjectClosureNoAddRef();
                if(tvclosure.Object) {
                    tjs_error hr = tvclosure.Object->PropSet(
                        0, nullptr, nullptr, param,
                        TJS_SELECT_OBJTHIS(tvclosure, objthis));
                    if(TJS_SUCCEEDED(hr))
                        return hr;
                    if(hr != TJS_E_NOTIMPL && hr != TJS_E_INVALIDTYPE &&
                       hr != TJS_E_INVALIDOBJECT)
                        return hr;
                }
                data = Find(membername, hint);
            }
        }

        if(!param)
            return TJS_E_INVALIDPARAM;

        CheckObjectClosureRemove(GetValue(data));
        try {
            GetValue(data).CopyRef(*param);
        } catch(...) {
            CheckObjectClosureAdd(GetValue(data));
            throw;
        }
        CheckObjectClosureAdd(GetValue(data));

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::GetCount(tjs_int *result,
                                         const tjs_char *membername,
                                         tjs_uint32 *hint,
                                         iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(!result)
            return TJS_E_INVALIDPARAM;

        *result = Count;

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::PropSetByVS(tjs_uint32 flag,
                                            tTJSVariantString *membername,
                                            const tTJSVariant *param,
                                            iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(membername == nullptr) {
            // no action is defined with the default member
            return TJS_E_INVALIDTYPE;
        }

        tTJSSymbolData *data;
        if(CallMissing) {
            data = Find((const tjs_char *)(*membername), membername->GetHint());
            if(!data) {
                // call 'missing' method
                if(CallSetMissing((const tjs_char *)(*membername), *param))
                    return TJS_S_OK;
            }
        }

        if(flag & TJS_MEMBERENSURE)
            data = Add(membername); // create a member when
                                    // TJS_MEMBERENSURE is specified
        else
            data = Find((const tjs_char *)(*membername), membername->GetHint());

        if(!data)
            return TJS_E_MEMBERNOTFOUND; // not found

        if(flag & TJS_HIDDENMEMBER)
            data->SymFlags |= TJS_SYMBOL_HIDDEN;
        else
            data->SymFlags &= ~TJS_SYMBOL_HIDDEN;

        if(flag & TJS_STATICMEMBER)
            data->SymFlags |= TJS_SYMBOL_STATIC;
        else
            data->SymFlags &= ~TJS_SYMBOL_STATIC;

        //-- below is mainly the same as TJSDefaultPropSet

        if(!(flag & TJS_IGNOREPROP)) {
            if(GetValue(data).Type() == tvtObject) {
                tTJSVariantClosure tvclosure =
                    GetValue(data).AsObjectClosureNoAddRef();
                if(tvclosure.Object) {
                    tjs_error hr = tvclosure.Object->PropSet(
                        0, nullptr, nullptr, param,
                        TJS_SELECT_OBJTHIS(tvclosure, objthis));
                    if(TJS_SUCCEEDED(hr))
                        return hr;
                    if(hr != TJS_E_NOTIMPL && hr != TJS_E_INVALIDTYPE &&
                       hr != TJS_E_INVALIDOBJECT)
                        return hr;
                }
                data = Find((const tjs_char *)(*membername),
                            membername->GetHint());
            }
        }

        if(!param)
            return TJS_E_INVALIDPARAM;

        CheckObjectClosureRemove(GetValue(data));
        try {
            GetValue(data).CopyRef(*param);
        } catch(...) {
            CheckObjectClosureAdd(GetValue(data));
            throw;
        }
        CheckObjectClosureAdd(GetValue(data));

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::EnumMembers(tjs_uint32 flag,
                                            tTJSVariantClosure *callback,
                                            iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        InternalEnumMembers(flag, callback, objthis);

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::DeleteMember(tjs_uint32 flag,
                                             const tjs_char *membername,
                                             tjs_uint32 *hint,
                                             iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(membername == nullptr) {
            return TJS_E_MEMBERNOTFOUND;
        }

        if(!DeleteByName(membername, hint))
            return TJS_E_MEMBERNOTFOUND;

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error TJSDefaultInvalidate(tjs_uint32 flag, tTJSVariant &targ,
                                   iTJSDispatch2 *objthis) {

        if(targ.Type() == tvtObject) {
            tTJSVariantClosure tvclosure = targ.AsObjectClosureNoAddRef();
            if(tvclosure.Object) {
                // bypass
                return tvclosure.Object->Invalidate(
                    flag, nullptr, nullptr,
                    TJS_SELECT_OBJTHIS(tvclosure, objthis));
            }
        }

        return TJS_S_FALSE;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::Invalidate(tjs_uint32 flag,
                                           const tjs_char *membername,
                                           tjs_uint32 *hint,
                                           iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(membername == nullptr) {
            if(IsInvalidated)
                return TJS_S_FALSE;
            _Finalize();
            return TJS_S_TRUE;
        }

        tTJSSymbolData *data = Find(membername, hint);

        if(!data) {
            if(CallMissing) {
                // call 'missing' method
                tTJSVariant value;
                if(CallGetMissing(membername, value))
                    return TJSDefaultInvalidate(flag, value, objthis);
            }
        }

        if(!data)
            return TJS_E_MEMBERNOTFOUND; // not found

        return TJSDefaultInvalidate(flag, GetValue(data), objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error TJSDefaultIsValid(tjs_uint32 flag, tTJSVariant &targ,
                                iTJSDispatch2 *objthis) {
        if(targ.Type() == tvtObject) {
            tTJSVariantClosure tvclosure = targ.AsObjectClosureNoAddRef();
            if(tvclosure.Object) {
                // bypass
                return tvclosure.Object->IsValid(
                    flag, nullptr, nullptr,
                    TJS_SELECT_OBJTHIS(tvclosure, objthis));
            }
        }

        // the target type is not tvtObject
        return TJS_S_TRUE;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::IsValid(tjs_uint32 flag,
                                        const tjs_char *membername,
                                        tjs_uint32 *hint,
                                        iTJSDispatch2 *objthis) {
        if(membername == nullptr) {
            if(IsInvalidated)
                return TJS_S_FALSE;
            return TJS_S_TRUE;
        }

        tTJSSymbolData *data = Find(membername, hint);

        if(!data) {
            if(CallMissing) {
                // call 'missing' method
                tTJSVariant value;
                if(CallGetMissing(membername, value))
                    return TJSDefaultIsValid(flag, value, objthis);
            }
        }

        if(!data)
            return TJS_E_MEMBERNOTFOUND; // not found

        return TJSDefaultIsValid(flag, GetValue(data), objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error TJSDefaultCreateNew(tjs_uint32 flag, tTJSVariant &targ,
                                  iTJSDispatch2 **result, tjs_int numparams,
                                  tTJSVariant **param, iTJSDispatch2 *objthis) {
        if(targ.Type() == tvtObject) {
            tTJSVariantClosure tvclosure = targ.AsObjectClosureNoAddRef();
            if(tvclosure.Object) {
                // bypass
                return tvclosure.Object->CreateNew(
                    flag, nullptr, nullptr, result, numparams, param,
                    TJS_SELECT_OBJTHIS(tvclosure, objthis));
            }
        }

        return TJS_E_INVALIDTYPE;
    }

    //---------------------------------------------------------------------------
    tjs_error
    tTJSCustomObject::CreateNew(tjs_uint32 flag, const tjs_char *membername,
                                tjs_uint32 *hint, iTJSDispatch2 **result,
                                tjs_int numparams, tTJSVariant **param,
                                iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(membername == nullptr) {
            // as an action of the default member, this object cannot
            // create an object because this object is not a class
            return TJS_E_INVALIDTYPE;
        }

        tTJSSymbolData *data = Find(membername, hint);

        if(!data) {
            if(CallMissing) {
                // call 'missing' method
                tTJSVariant value;
                if(CallGetMissing(membername, value))
                    return TJSDefaultCreateNew(flag, value, result, numparams,
                                               param, objthis);
            }
        }

        if(!data)
            return TJS_E_MEMBERNOTFOUND; // not found

        return TJSDefaultCreateNew(flag, GetValue(data), result, numparams,
                                   param, objthis);
    }
    //---------------------------------------------------------------------------
    /*
    tjs_error
    tTJSCustomObject::GetSuperClass(tjs_uint32 flag, iTJSDispatch2
    **result, iTJSDispatch2 *objthis)
    {
            // TODO: GetSuperClass's reason for being
            if(!GetValidity())
                    return TJS_E_INVALIDOBJECT;

            return TJS_E_NOTIMPL;
    }
    */
    //---------------------------------------------------------------------------
    tjs_error TJSDefaultIsInstanceOf(tjs_uint32 flag, tTJSVariant &targ,
                                     const tjs_char *name,
                                     iTJSDispatch2 *objthis) {
        tTJSVariantType vt;
        vt = targ.Type();
        if(vt == tvtVoid) {
            return TJS_S_FALSE;
        }

        if(!TJS_strcmp(name, TJS_W("Object")))
            return TJS_S_TRUE;

        switch(vt) {
            case tvtVoid:
                return TJS_S_FALSE; // returns always false about
                                    // tvtVoid
            case tvtInteger:
            case tvtReal:
                if(!TJS_strcmp(name, TJS_W("Number")))
                    return TJS_S_TRUE;
                return TJS_S_FALSE;
            case tvtString:
                if(!TJS_strcmp(name, TJS_W("String")))
                    return TJS_S_TRUE;
                return TJS_S_FALSE;
            case tvtOctet:
                if(!TJS_strcmp(name, TJS_W("Octet")))
                    return TJS_S_TRUE;
                return TJS_S_FALSE;
            case tvtObject:
                if(vt == tvtObject) {
                    tTJSVariantClosure tvclosure =
                        targ.AsObjectClosureNoAddRef();
                    if(tvclosure.Object) {
                        // bypass
                        return tvclosure.Object->IsInstanceOf(
                            flag, nullptr, nullptr, name,
                            TJS_SELECT_OBJTHIS(tvclosure, objthis));
                    }
                    return TJS_S_FALSE;
                }
        }

        return TJS_S_FALSE;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::IsInstanceOf(tjs_uint32 flag,
                                             const tjs_char *membername,
                                             tjs_uint32 *hint,
                                             const tjs_char *classname,
                                             iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        if(membername == nullptr) {
            // always returns true if "Object" is specified
            if(!TJS_strcmp(classname, TJS_W("Object"))) {
                return TJS_S_TRUE;
            }

            // look for the class instance information
            for(tjs_uint i = 0; i < ClassNames.size(); i++) {
                if(!TJS_strcmp(ClassNames[i].c_str(), classname)) {
                    return TJS_S_TRUE;
                }
            }

            return TJS_S_FALSE;
        }

        tTJSSymbolData *data = Find(membername, hint);

        if(!data) {
            if(CallMissing) {
                // call 'missing' method
                tTJSVariant value;
                if(CallGetMissing(membername, value))
                    return TJSDefaultIsInstanceOf(flag, value, classname,
                                                  objthis);
            }
        }

        if(!data)
            return TJS_E_MEMBERNOTFOUND; // not found

        return TJSDefaultIsInstanceOf(flag, GetValue(data), classname, objthis);
    }

    //---------------------------------------------------------------------------
    tjs_error TJSDefaultOperation(tjs_uint32 flag, tTJSVariant &targ,
                                  tTJSVariant *result, const tTJSVariant *param,
                                  iTJSDispatch2 *objthis) {
        tjs_uint32 op = flag & TJS_OP_MASK;

        if(op != TJS_OP_INC && op != TJS_OP_DEC && param == nullptr)
            return TJS_E_INVALIDPARAM;

        if(op < TJS_OP_MIN || op > TJS_OP_MAX)
            return TJS_E_INVALIDPARAM;

        if(targ.Type() == tvtObject) {
            // the member may be a property handler if the member's
            // type is "tvtObject" so here try to access the object.
            tjs_error hr;

            tTJSVariantClosure tvclosure;
            tvclosure = targ.AsObjectClosureNoAddRef();
            if(tvclosure.Object) {
                iTJSDispatch2 *ot = TJS_SELECT_OBJTHIS(tvclosure, objthis);

                tTJSVariant tmp;
                hr = tvclosure.Object->PropGet(0, nullptr, nullptr, &tmp, ot);
                if(TJS_SUCCEEDED(hr)) {
                    TJSDoVariantOperation(op, tmp, param);

                    hr = tvclosure.Object->PropSet(0, nullptr, nullptr, &tmp,
                                                   ot);
                    if(TJS_FAILED(hr))
                        return hr;

                    if(result)
                        result->CopyRef(tmp);

                    return TJS_S_OK;
                } else if(hr != TJS_E_NOTIMPL && hr != TJS_E_INVALIDTYPE &&
                          hr != TJS_E_INVALIDOBJECT) {
                    return hr;
                }

                // normal operation is proceeded if "PropGet" is
                // failed.
            }
        }

        TJSDoVariantOperation(op, targ, param);

        if(result)
            result->CopyRef(targ);

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::Operation(tjs_uint32 flag,
                                          const tjs_char *membername,
                                          tjs_uint32 *hint, tTJSVariant *result,
                                          const tTJSVariant *param,
                                          iTJSDispatch2 *objthis) {
        if(!GetValidity())
            return TJS_E_INVALIDOBJECT;

        // operation about the member
        // processing line is the same as above function

        if(membername == nullptr) {
            return TJS_E_INVALIDTYPE;
        }

        tjs_uint32 op = flag & TJS_OP_MASK;

        if(op != TJS_OP_INC && op != TJS_OP_DEC && param == nullptr)
            return TJS_E_INVALIDPARAM;

        if(op < TJS_OP_MIN || op > TJS_OP_MAX)
            return TJS_E_INVALIDPARAM;

        tTJSSymbolData *data = Find(membername, hint);

        if(!data) {
            if(CallMissing) {
                // call default operation
                return inherited::Operation(flag, membername, hint, result,
                                            param, objthis);
            }
        }

        if(!data)
            return TJS_E_MEMBERNOTFOUND; // not found

        if(GetValue(data).Type() == tvtObject) {
            tjs_error hr;

            tTJSVariantClosure tvclosure;
            tvclosure = GetValue(data).AsObjectClosureNoAddRef();
            if(tvclosure.Object) {
                iTJSDispatch2 *ot = TJS_SELECT_OBJTHIS(tvclosure, objthis);

                tTJSVariant tmp;
                hr = tvclosure.Object->PropGet(0, nullptr, nullptr, &tmp, ot);
                if(TJS_SUCCEEDED(hr)) {
                    TJSDoVariantOperation(op, tmp, param);

                    hr = tvclosure.Object->PropSet(0, nullptr, nullptr, &tmp,
                                                   ot);
                    if(TJS_FAILED(hr))
                        return hr;

                    if(result)
                        result->CopyRef(tmp);

                    return TJS_S_OK;
                } else if(hr != TJS_E_NOTIMPL && hr != TJS_E_INVALIDTYPE &&
                          hr != TJS_E_INVALIDOBJECT) {
                    return hr;
                }
            }
        }

        CheckObjectClosureRemove(GetValue(data));

        tTJSVariant &tmp = GetValue(data);
        try {
            TJSDoVariantOperation(op, tmp, param);
        } catch(...) {
            CheckObjectClosureAdd(GetValue(data));
            throw;
        }
        CheckObjectClosureAdd(GetValue(data));

        if(result)
            result->CopyRef(tmp);

        return TJS_S_OK;
    }

    //---------------------------------------------------------------------------
    tjs_error
    tTJSCustomObject::NativeInstanceSupport(tjs_uint32 flag, tjs_int32 classid,
                                            iTJSNativeInstance **pointer) {
        if(flag == TJS_NIS_GETINSTANCE) {
            // Search from the oldest slot.  REGISTER intentionally permits
            // duplicate class IDs, so this returns the first/oldest match.
            for(tjs_int i = 0; i < TJS_MAX_NATIVE_CLASS; i++) {
                if(ClassIDs[i] == classid) {
                    *pointer = ClassInstances[i];
                    return TJS_S_OK;
                }
            }
            return TJS_E_FAIL;
        }

        if(flag == TJS_NIS_REGISTER) {
            // Append to the first empty slot.  Do not replace an existing ID
            // (including an equal ID); a full four-slot container returns
            // TJS_E_FAIL and leaves both the slots and caller pointer alone.
            for(tjs_int i = 0; i < TJS_MAX_NATIVE_CLASS; i++) {
                if(ClassIDs[i] == -1) {
                    // found... writes there
                    ClassIDs[i] = classid;
                    ClassInstances[i] = *pointer;
                    return TJS_S_OK;
                }
            }
            return TJS_E_FAIL;
        }

        return TJS_E_NOTIMPL;
    }

    //---------------------------------------------------------------------------
    tjs_error tTJSCustomObject::ClassInstanceInfo(tjs_uint32 flag, tjs_uint num,
                                                  tTJSVariant *value) {
        switch(flag) {
            case TJS_CII_ADD: {
                // add value
                ttstr name = value->AsStringNoAddRef();
                if(TJSObjectHashMapEnabled() && ClassNames.size() == 0)
                    TJSObjectHashSetType(this,
                                         TJS_W("instance of class ") + name);
                // First class name is used for the object classname
                // because the order of the class name
                // registration is from descendant to ancestor.
                ClassNames.push_back(name);
                return TJS_S_OK;
            }

            case TJS_CII_GET: {
                // get value
                if(num >= ClassNames.size())
                    return TJS_E_FAIL;
                *value = ClassNames[num];
                return TJS_S_OK;
            }

            case TJS_CII_SET_FINALIZE: {
                // set 'finalize' method name
                finalize_name = *value;
                CallFinalize = !finalize_name.IsEmpty();
                return TJS_S_OK;
            }

            case TJS_CII_SET_MISSING: {
                // set 'missing' method name
                missing_name = *value;
                CallMissing = !missing_name.IsEmpty();
                return TJS_S_OK;
            }
        }

        return TJS_E_NOTIMPL;
    }
    //---------------------------------------------------------------------------

    //---------------------------------------------------------------------------
    // TJSCreateCustomObject
    //---------------------------------------------------------------------------
    iTJSDispatch2 *TJSCreateCustomObject() {
        // utility function; returns newly created empty
        // tTJSCustomObject
        return new tTJSCustomObject();
    }
    //---------------------------------------------------------------------------

} // namespace TJS
