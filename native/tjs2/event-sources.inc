// Included in the bridge's private namespace. TimerIntf and EventIntf keep
// the action closure in TJS. Only the owner and clock state are scheduled by
// the host. In particular, the receiver of a rebound method can differ from
// the object from which the method was obtained.
static void eventSourceRequest(Vm* vm, const tjs_char* operation, int count,
                               tTJSVariant** args, tTJSVariant* result = nullptr) {
    std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), count, args));
    if(!reply) TJS_eTJSError(u"Event source request returned no response");
    resolveReply(vm, *reply, result);
}

struct EventSourceType {
    Vm* vm;
    tjs_int32 classId;
    bool timer;
};

class EventSourceInstance final : public tTJSNativeInstance {
    EventSourceType type;
    tTJSVariant action;
    ttstr actionName;
    tjs_int64 id = 0;
    bool attached = false, retired = false;
public:
    explicit EventSourceInstance(EventSourceType type) : type(type), actionName(u"action") {
        // A game can deliberately give a timer its own method. Sever this
        // private edge during terminal cleanup even for an unreachable cycle.
        type.vm->nativeStates.insert(&action);
    }
    ~EventSourceInstance() override { type.vm->nativeStates.erase(&action); }
    bool matches(EventSourceType other) const {
        return type.vm == other.vm && type.classId == other.classId && !retired;
    }
    tjs_int64 schedule(iTJSDispatch2* receiver, bool bind = false) {
        if(!id) {
            tTJSVariant kind(type.timer ? u"timer" : u"trigger"), owner(receiver, receiver),
                enabled(static_cast<tjs_int>(bind)), value;
            tTJSVariant* args[] = {&kind, &owner, &enabled};
            eventSourceRequest(type.vm, u"Events.create", 3, args, &value);
            if(value.Type() != tvtInteger || value.AsInteger() <= 0)
                TJS_eTJSError(u"Invalid event source identifier");
            id = value.AsInteger();
        } else if(bind && !attached) {
            // A derived class may set properties before super.Timer().
            tTJSVariant identifier(id);
            tTJSVariant* args[] = {&identifier};
            eventSourceRequest(type.vm, u"Events.attach", 1, args);
        }
        attached = attached || bind;
        return id;
    }
    tjs_error Construct(tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        // TimerImpl::Construct ignores the base's missing-argument return,
        // leaving Owner unset. An explicit null action still sets Owner.
        if(count < 1) {
            if(!type.timer) return TJS_E_BADPARAMCOUNT;
            schedule(receiver);
            return TJS_S_OK;
        }
        const ttstr name = count > 1 && args[1]->Type() != tvtVoid ? ttstr(*args[1]) : actionName;
        args[0]->AsObjectClosureNoAddRef();
        tTJSVariant next(*args[0]);
        schedule(receiver, true);
        actionName = name;
        action = next;
        return TJS_S_OK;
    }
    void Invalidate() override {
        if(retired || shuttingDown) return;
        // Cancel queued leases before releasing an action whose finalizer
        // may enter the game again. The weak observer covers failed teardown.
        if(id) {
            tTJSVariant identifier(id);
            tTJSVariant* args[] = {&identifier};
            eventSourceRequest(type.vm, u"Events.destroy", 1, args);
        }
        retired = true;
        id = 0;
        type.vm->nativeStates.erase(&action);
        action.Clear();
    }
    tjs_error notify(iTJSDispatch2* receiver, tTJSVariant* result) {
        if(!attached || action.Type() != tvtObject || !action.AsObjectNoAddRef()) return TJS_S_OK;
        // Keep the closure, name and fresh event alive across a suspending
        // callback, even if it invalidates or reconfigures its own source.
        krkr::ExecutionFrame delegation(2);
        tTJSVariant callback(action);
        ttstr name(actionName);
        krkr::NativeOwner<iTJSDispatch2> event(TJSCreateDictionaryObject());
        tTJSVariant kind(type.timer ? u"onTimer" : u"onFire"), target(receiver, receiver);
        const auto flags = TJS_MEMBERENSURE | TJS_IGNOREPROP;
        auto status = event->PropSet(flags, u"type", nullptr, &kind, event.get());
        if(TJS_FAILED(status)) return status;
        status = event->PropSet(flags, u"target", nullptr, &target, event.get());
        if(TJS_FAILED(status)) return status;
        tTJSVariant value(event.get(), event.get());
        tTJSVariant* args[] = {&value};
        // TVP_ACTION_INVOKE_END_NAME ignores a failed member lookup. An
        // exception thrown by game code must still escape the native method.
        callback.AsObjectClosureNoAddRef().FuncCall(0, name.GetLen() ? name.c_str() : nullptr,
            nullptr, result, 1, args, nullptr);
        return TJS_S_OK;
    }
    void queue(bool trigger) {
        if(!attached) return;
        tTJSVariant identifier(id);
        tTJSVariant* args[] = {&identifier};
        eventSourceRequest(type.vm, trigger ? u"Events.trigger" : u"Events.cancel", 1, args);
    }
};

static tjs_error eventSourceInstance(EventSourceType type, iTJSDispatch2* receiver, EventSourceInstance*& source) {
    if(!receiver) return TJS_E_NATIVECLASSCRASH;
    if(shuttingDown) return TJS_E_INVALIDOBJECT;
    const auto* object = dynamic_cast<tTJSCustomObject*>(receiver);
    if(object && !object->IsLifetimeValid()) return TJS_E_INVALIDOBJECT;
    iTJSNativeInstance* instance = nullptr;
    if(TJS_FAILED(receiver->NativeInstanceSupport(TJS_NIS_GETINSTANCE, type.classId, &instance)))
        return TJS_E_NATIVECLASSCRASH;
    source = dynamic_cast<EventSourceInstance*>(instance);
    return source && source->matches(type) ? TJS_S_OK : TJS_E_NATIVECLASSCRASH;
}

class EventSourceConstructor final : public tTJSNativeClassConstructor {
    EventSourceType type;
public:
    explicit EventSourceConstructor(EventSourceType type) : tTJSNativeClassConstructor(nullptr), type(type) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassConstructor::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        EventSourceInstance* source = nullptr;
        const auto status = eventSourceInstance(type, receiver, source);
        if(TJS_FAILED(status)) return status;
        return source->Construct(count, args, receiver);
    }
};

enum class EventOperation { Notify, Trigger, Cancel };
class EventSourceMethod final : public tTJSNativeClassMethod {
    EventSourceType type;
    EventOperation operation;
public:
    EventSourceMethod(EventSourceType type, EventOperation operation)
        : tTJSNativeClassMethod(nullptr), type(type), operation(operation) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        EventSourceInstance* source = nullptr;
        const auto status = eventSourceInstance(type, receiver, source);
        if(TJS_FAILED(status)) return status;
        if(operation == EventOperation::Notify) return source->notify(receiver, result);
        source->queue(operation == EventOperation::Trigger);
        return TJS_S_OK;
    }
};

enum class EventConversion { Real, Boolean, Integer };
class EventSourceProperty final : public tTJSNativeClassProperty {
    EventSourceType type;
    const tjs_char* name;
    EventConversion conversion;
    tjs_error dispatch(iTJSDispatch2* receiver, tTJSVariant* result, const tTJSVariant* input) {
        EventSourceInstance* source = nullptr;
        const auto status = eventSourceInstance(type, receiver, source);
        if(TJS_FAILED(status)) return status;
        tTJSVariant value;
        if(input) {
            switch(conversion) {
                case EventConversion::Real: value = input->AsReal(); break;
                case EventConversion::Boolean: value = static_cast<tjs_int>(input->operator bool()); break;
                case EventConversion::Integer: value = static_cast<tjs_int>(*input); break;
            }
        }
        const auto id = source->schedule(receiver);
        // KAG's skip mode writes zero for every character. Avoid constructing
        // a property name or a script argument list on the common fast path.
        if(input && conversion == EventConversion::Real && repeatedTimerZero(type.vm, id, value.AsReal()))
            return TJS_S_OK;
        tTJSVariant identifier(id), key(name);
        tTJSVariant* args[] = {&identifier, &key, &value};
        eventSourceRequest(type.vm, input ? u"Events.set" : u"Events.get", input ? 3 : 2, args, result);
        return TJS_S_OK;
    }
public:
    EventSourceProperty(EventSourceType type, const tjs_char* name, EventConversion conversion)
        : tTJSNativeClassProperty(nullptr, nullptr), type(type), name(name), conversion(conversion) {}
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

class EventSourceClass final : public tTJSNativeClass {
    EventSourceType type;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    EventSourceClass(Vm* vm, bool timer) : tTJSNativeClass(timer ? u"Timer" : u"AsyncTrigger"),
        type{vm, TJSRegisterNativeClass(timer ? u"Timer" : u"AsyncTrigger"), timer} {
        const auto* name = timer ? u"Timer" : u"AsyncTrigger";
        SetClassID(type.classId);
        RegisterNCM(name, new EventSourceConstructor(type), name, nitMethod);
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(noOp), name, nitMethod);
        RegisterNCM(timer ? u"onTimer" : u"onFire", new EventSourceMethod(type, EventOperation::Notify), name, nitMethod);
        const auto property = [this, name](const tjs_char* key, EventConversion conversion) {
            RegisterNCM(key, new EventSourceProperty(type, key, conversion), name, nitProperty);
        };
        if(timer) {
            property(u"interval", EventConversion::Real);
            property(u"enabled", EventConversion::Boolean);
            property(u"capacity", EventConversion::Integer);
        } else {
            RegisterNCM(u"trigger", new EventSourceMethod(type, EventOperation::Trigger), name, nitMethod);
            RegisterNCM(u"cancel", new EventSourceMethod(type, EventOperation::Cancel), name, nitMethod);
            property(u"cached", EventConversion::Boolean);
        }
        property(u"mode", EventConversion::Integer);
    }
    iTJSNativeInstance* CreateNativeInstance() override { return new EventSourceInstance(type); }
};
