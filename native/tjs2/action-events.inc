// VM-side controls that share the original TVP action(event) convention.
// All dispatch and closure releases stay on the suspendable TJS stack.
static void nativeBindingRequest(Vm* vm, const tjs_char* operation, int count,
                                 tTJSVariant** args, tTJSVariant* result = nullptr) {
    std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), count, args));
    if(!reply) TJS_eTJSError(u"Native binding request returned no response");
    resolveReply(vm, *reply, result);
}

static tjs_error invokeActionFields(const tTJSVariant& action, iTJSDispatch2* receiver,
    const tjs_char* kind, const ttstr& member, tTJSVariant* result,
    const tjs_char* const* fields, tjs_int required, tjs_int count, tTJSVariant** arguments) {
    // The stock macros check arity only when the owner is non-null.
    if(action.Type() != tvtObject || !action.AsObjectNoAddRef()) return TJS_S_OK;
    if(count < required) return TJS_E_BADPARAMCOUNT;
    krkr::ExecutionFrame delegation(2);
    // The callback may invalidate its target or install a different action.
    tTJSVariant callback(action);
    ttstr name(member);
    krkr::NativeOwner<iTJSDispatch2> event(TJSCreateDictionaryObject());
    tTJSVariant type(kind), target(receiver, receiver);
    const auto flags = TJS_MEMBERENSURE | TJS_IGNOREPROP;
    auto status = event->PropSet(flags, u"type", nullptr, &type, event.get());
    if(TJS_FAILED(status)) return status;
    status = event->PropSet(flags, u"target", nullptr, &target, event.get());
    if(TJS_FAILED(status)) return status;
    // EventIntf.h copies each original variant, including a property
    // object or a bound closure. Missing optional fields stay void.
    tTJSVariant missing;
    for(tjs_int i = 0; fields[i]; ++i) {
        status = event->PropSet(flags, fields[i], nullptr, i < count ? arguments[i] : &missing, event.get());
        if(TJS_FAILED(status)) return status;
    }
    tTJSVariant value(event.get(), event.get());
    tTJSVariant* args[] = {&value};
    // TVP_ACTION_INVOKE_END ignores a failed lookup, but preserves an
    // action result and propagates exceptions raised by game code.
    callback.AsObjectClosureNoAddRef().FuncCall(0, name.GetLen() ? name.c_str() : nullptr,
        nullptr, result, 1, args, nullptr);
    return TJS_S_OK;
}

static tjs_error invokeActionEvent(const tTJSVariant& action, iTJSDispatch2* receiver,
    const tjs_char* kind, const ttstr& member, tTJSVariant* result,
    const tjs_char* field = nullptr, tTJSVariant* argument = nullptr) {
    const tjs_char* fields[] = {field, nullptr};
    return invokeActionFields(action, receiver, kind, member, result, fields, field ? 1 : 0,
        argument ? 1 : 0, &argument);
}

// Inspect actual array storage without dispatching script count/index properties.
static tTJSArrayNI* nativeArrayInstance(const tTJSVariant& value) {
    auto* object = value.Type() == tvtObject ? dynamic_cast<tTJSArrayObject*>(value.AsObjectNoAddRef()) : nullptr;
    iTJSNativeInstance* instance = nullptr;
    if(!object || !object->IsLifetimeValid() ||
       TJS_FAILED(object->NativeInstanceSupport(TJS_NIS_GETINSTANCE, TJSGetArrayClassID(), &instance)))
        return nullptr;
    return dynamic_cast<tTJSArrayNI*>(instance);
}

// Only use this checked accessor for arrays created by the bridge.
static std::deque<tTJSVariant>& bindingArray(const tTJSVariant& value) {
    auto* array = nativeArrayInstance(value);
    if(!array) TJS_eTJSError(u"Expected an internal host array");
    return array->Items;
}

// A private action or collection may point back to its owner.
// Give terminal VM disposal a way to break each of these private edges.
class NativeStateValue {
    Vm* vm;
public:
    tTJSVariant value;
    explicit NativeStateValue(Vm* vm) : vm(vm) { vm->nativeStates.insert(&value); }
    ~NativeStateValue() { vm->nativeStates.erase(&value); }
    NativeStateValue(const NativeStateValue&) = delete;
    NativeStateValue& operator=(const NativeStateValue&) = delete;
};
