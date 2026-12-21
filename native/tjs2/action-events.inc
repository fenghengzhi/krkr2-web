// VM-side controls that share the original TVP action(event) convention.
// All dispatch and closure releases stay on the suspendable TJS stack.
static void nativeBindingRequest(Vm* vm, const tjs_char* operation, int count,
                                 tTJSVariant** args, tTJSVariant* result = nullptr) {
    std::unique_ptr<Reply> reply(dispatch_host(vm, operation, TJS_strlen(operation), count, args));
    if(!reply) TJS_eTJSError(u"Native binding request returned no response");
    resolveReply(vm, *reply, result);
}

static tjs_error invokeActionEvent(const tTJSVariant& action, iTJSDispatch2* receiver,
    const tjs_char* kind, const ttstr& member, tTJSVariant* result,
    const tjs_char* field = nullptr, tTJSVariant* argument = nullptr) {
    // The stock macros check arity only when the owner is non-null.
    if(action.Type() != tvtObject || !action.AsObjectNoAddRef()) return TJS_S_OK;
    if(field && !argument) return TJS_E_BADPARAMCOUNT;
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
    if(field) {
        status = event->PropSet(flags, field, nullptr, argument, event.get());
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
