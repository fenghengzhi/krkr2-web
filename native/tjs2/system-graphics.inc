// SystemIntf.cpp reads indexed properties on the incoming closure. A
// dictionary, an Array with a hole and a script-defined missing handler can
// all supply image names. No count, iterator or script-level add is required.
class SystemTouchImages final : public tTJSNativeClassMethod {
    Vm* vm;
public:
    explicit SystemTouchImages(Vm* vm) : tTJSNativeClassMethod(nullptr), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        krkr::ExecutionFrame delegation(2);
        tTJSVariant source(*args[0]);
        const auto list = source.AsObjectClosureNoAddRef();
        if(!list.Object) return TJS_E_INVALIDOBJECT;
        krkr::NativeOwner<iTJSDispatch2> output(TJSCreateArrayObject());
        for(tjs_int index = 0;; ++index) {
            tTJSVariant value;
            const auto read = list.Object->PropGetByNum(0, index, &value, list.ObjThis);
            if(TJS_FAILED(read) || value.Type() == tvtVoid) break;
            if(index >= 4096) TJS_eTJSError(u"Image preload list exceeds 4096 entries");
            tTJSVariant text{ttstr(value)};
            const auto written = output->PropSetByNum(TJS_MEMBERENSURE | TJS_IGNOREPROP, index, &text, output.get());
            if(TJS_FAILED(written)) return written;
        }
        // Convert the limits only after every getter has completed. The
        // timeout is a full 64-bit tick delta even on the 32-bit engine.
        tTJSVariant names(output.get(), output.get()), limit(0), timeout(0);
        if(count >= 2 && args[1]->Type() != tvtVoid) limit = static_cast<tjs_int>(*args[1]);
        if(count >= 3 && args[2]->Type() != tvtVoid) timeout = static_cast<tjs_int64>(*args[2]);
        tTJSVariant* input[] = {&names, &limit, &timeout};
        nativeBindingRequest(vm, u"System.touchImages", 3, input);
        return TJS_S_OK;
    }
};
