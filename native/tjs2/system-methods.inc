// The argument frame belongs to the game. Keep conversions and any nested
// modal continuation on it, without looking up a script's __host member.
enum class SystemCall {
    SetArgument, AddContinuous, RemoveContinuous, KeyState, Tick, ClearImages,
    Exit, Terminate, Inform, InputString, Color
};
struct SystemMethodPolicy {
    const tjs_char* name;
    SystemCall call;
    tjs_int minimum;
};
constexpr SystemMethodPolicy systemMethodPolicies[] = {
    {u"setArgument", SystemCall::SetArgument, 2},
    {u"addContinuousHandler", SystemCall::AddContinuous, 1},
    {u"removeContinuousHandler", SystemCall::RemoveContinuous, 1},
    {u"getKeyState", SystemCall::KeyState, 1},
    {u"getTickCount", SystemCall::Tick, 0},
    {u"clearGraphicCache", SystemCall::ClearImages, 0},
    {u"exit", SystemCall::Exit, 0},
    {u"terminate", SystemCall::Terminate, 0},
    {u"inform", SystemCall::Inform, 1},
    {u"inputString", SystemCall::InputString, 3},
    {u"toActualColor", SystemCall::Color, 1},
};

class SystemMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const SystemMethodPolicy& policy;

    void dialog(tTJSVariant* result, tjs_int count, tTJSVariant** args) {
        const bool input = policy.call == SystemCall::InputString;
        tTJSVariant initial{input ? ttstr(*args[2]) : ttstr()};
        tTJSVariant prompt{ttstr(*args[input ? 1 : 0])};
        tTJSVariant caption{input ? ttstr(*args[0]) :
            count >= 2 && args[1]->Type() != tvtVoid ? ttstr(*args[1]) : ttstr(u"Information")};
        // The request object is the identity of this invocation, including
        // while a timer or a second dialog reenters the suspended caller.
        krkr::NativeOwner<iTJSDispatch2> token(TJSCreateDictionaryObject());
        tTJSVariant request(token.get(), token.get()), kind(input ? u"input-string" : u"inform");
        tTJSVariant* fields[] = {&request, &kind, &caption, &prompt, &initial};
        try {
            nativeBindingRequest(vm, u"System.dialog", 5, fields, input ? result : nullptr);
        } catch(...) {
            // Opening may have reserved a modal scope before a later native
            // release failed. Never cancel any other outstanding invocation.
            try { nativeBindingRequest(vm, u"System.dialogAbort", 1, fields); } catch(...) {}
            throw;
        }
    }

    void continuous(tTJSVariant* callback) {
        // Validate the native closure before accessing the event registry.
        callback->AsObjectClosureNoAddRef();
        if(policy.call == SystemCall::RemoveContinuous) {
            nativeBindingRequest(vm, u"System.removeContinuous", 1, &callback);
            return;
        }
        tTJSVariant present;
        nativeBindingRequest(vm, u"System.hasContinuous", 1, &callback, &present);
        if(present.operator bool()) return;
        tTJSVariant name(u"-contfreq"), setting;
        tTJSVariant* option = &name;
        nativeBindingRequest(vm, u"System.getArgument", 1, &option, &setting);
        tTJSVariant frequency(static_cast<tjs_int>(setting));
        tTJSVariant* fields[] = {callback, &frequency};
        nativeBindingRequest(vm, u"System.addContinuous", 2, fields);
    }

    void setArgument(tTJSVariant** args) {
        const ttstr key(*args[0]);
        tTJSVariant name(key), value{ttstr(*args[1])}, repeat;
        tTJSVariant* fields[] = {&name, &value};
        nativeBindingRequest(vm, u"System.setArgument", 2, fields, &repeat);
        if(repeat.Type() == tvtVoid) return;
        // Only a configured window returns a live pad timing update.
        const auto* split = TJS_strchr(key.c_str(), u'=');
        name = split ? ttstr(key.c_str(), split - key.c_str()) : ttstr(key.c_str());
        value = static_cast<tjs_int>(repeat);
        nativeBindingRequest(vm, u"Input.padRepeat", 2, fields);
    }
public:
    SystemMethod(Vm* vm, const SystemMethodPolicy& policy)
        : tTJSNativeClassMethod(nullptr), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(result) result->Clear();
        if(count < policy.minimum) return TJS_E_BADPARAMCOUNT;
        krkr::ExecutionFrame delegation(2);
        switch(policy.call) {
        case SystemCall::SetArgument:
            setArgument(args);
            break;
        case SystemCall::AddContinuous:
        case SystemCall::RemoveContinuous:
            continuous(args[0]);
            break;
        case SystemCall::KeyState: {
            // An unused query still consumes the observed key's press edge.
            tTJSVariant code(static_cast<tjs_int>(*args[0])), kind(u"keyState");
            tTJSVariant current(static_cast<tjs_int>(count < 2 || args[1]->operator bool()));
            tTJSVariant* fields[] = {&code, &kind, &current};
            nativeBindingRequest(vm, u"Input.get", 3, fields, result);
            break;
        }
        case SystemCall::Tick:
            if(result) nativeBindingRequest(vm, u"System.tick", 0, nullptr, result);
            break;
        case SystemCall::ClearImages:
            nativeBindingRequest(vm, u"System.clearGraphicCache", 0, nullptr);
            break;
        case SystemCall::Exit:
            nativeBindingRequest(vm, u"System.exit", 0, nullptr);
            break;
        case SystemCall::Terminate:
            nativeBindingRequest(vm, u"System.terminate", 0, nullptr);
            break;
        case SystemCall::Inform:
        case SystemCall::InputString:
            dialog(result, count, args);
            break;
        case SystemCall::Color:
            if(result) {
                tTJSVariant color(static_cast<tjs_int>(*args[0]));
                tTJSVariant* argument = &color;
                nativeBindingRequest(vm, u"System.toActualColor", 1, &argument, result);
            }
            break;
        }
        return TJS_S_OK;
    }
};

enum class SystemSettingType { ReadOnly, Integer, Boolean, String };
class SystemHostSetting final : public tTJSNativeClassProperty {
    Vm* vm;
    const tjs_char* operation;
    SystemSettingType type;
public:
    SystemHostSetting(Vm* vm, const tjs_char* operation, SystemSettingType type)
        : tTJSNativeClassProperty(nullptr, nullptr), vm(vm), operation(operation), type(type) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, context);
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(!result) return TJS_E_FAIL;
        nativeBindingRequest(vm, operation, 0, nullptr, result);
        return TJS_S_OK;
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, context);
        if(type == SystemSettingType::ReadOnly) return TJS_E_ACCESSDENYED;
        if(!context) return TJS_E_NATIVECLASSCRASH;
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(!input) return TJS_E_FAIL;
        tTJSVariant setting;
        if(type == SystemSettingType::String) setting = ttstr(*input);
        else if(type == SystemSettingType::Boolean) setting = static_cast<tjs_int>(input->operator bool());
        else setting = static_cast<tjs_int>(*input);
        tTJSVariant* args[] = {&setting};
        nativeBindingRequest(vm, operation, 1, args);
        return TJS_S_OK;
    }
};
