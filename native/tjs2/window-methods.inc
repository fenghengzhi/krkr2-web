// WindowIntf.cpp converts the optional parameter object before WindowImpl
// validates the event name. Both field getters use Object as their receiver,
// even if the caller supplied a closure bound to a different object.
static tjs_error postWindowInput(Vm* vm, tTJSVariant& id, tjs_int count,
                                 tTJSVariant** args, tTJSVariant* result = nullptr) {
    const ttstr event(*args[0]);
    iTJSDispatch2* parameters = count >= 2 ? args[1]->AsObjectNoAddRef() : nullptr;
    if(event != u"onKeyDown" && event != u"onKeyUp" && event != u"onKeyPress")
        TJS_eTJSError(krkr::formatTvpMessage(u"TVPSpecifiedEventNameIsUnknown", &event, 1));
    if(!parameters)
        TJS_eTJSError(krkr::formatTvpMessage(u"TVPSpecifiedEventNeedsParameter", &event, 1));
    // A getter may reenter this method or release the caller's last
    // reference to the parameter object before the second read.
    krkr::ExecutionFrame delegation(2);
    tTJSVariant retained(parameters);
    auto field = [&](const tjs_char* key) -> tjs_uint32 {
        tTJSVariant value;
        if(TJS_FAILED(parameters->PropGet(0, key, nullptr, &value, parameters))) {
            const ttstr parts[] = { event, ttstr(key) };
            TJS_eTJSError(krkr::formatTvpMessage(u"TVPSpecifiedEventNeedsParameter2", parts, 2));
        }
        return static_cast<tjs_uint32>(static_cast<tjs_int>(value));
    };
    const auto key = field(u"key");
    const auto shift = event == u"onKeyPress" ? 0u : field(u"shift");
    tTJSVariant values[] = { id, tTJSVariant(event),
        tTJSVariant(static_cast<tjs_int64>(key)), tTJSVariant(static_cast<tjs_int64>(shift)) };
    tTJSVariant* parametersOut[] = { &values[0], &values[1], &values[2], &values[3] };
    nativeBindingRequest(vm, u"Window.postInputNative", 4, parametersOut, result);
    return TJS_S_OK;
}

enum class WindowForm {
    Action, Post, Update, Activate, HideCursor, Mask, RemoveMask,
    Size, InnerSize, Position, LayerPosition, Zoom, MinSize, MaxSize, Candidates
};
using WindowPolicy = InputMethodPolicy<WindowForm>;

constexpr WindowPolicy windowMethods[] = {
    {u"findFullScreenCandidates", WindowForm::Candidates, 5},
    {u"onResize", WindowForm::Action, 0},
    {u"onActivate", WindowForm::Action, 0},
    {u"onDeactivate", WindowForm::Action, 0},
    {u"onPopupHide", WindowForm::Action, 0},
    {u"onKeyDown", WindowForm::Action, 2, {u"key", u"shift"}},
    {u"onKeyUp", WindowForm::Action, 2, {u"key", u"shift"}},
    {u"onKeyPress", WindowForm::Action, 1, {u"key"}},
    {u"onFileDrop", WindowForm::Action, 1, {u"files"}},
    {u"postInputEvent", WindowForm::Post, 1},
    {u"update", WindowForm::Update, 0},
    {u"bringToFront", WindowForm::Activate, 0},
    {u"hideMouseCursor", WindowForm::HideCursor, 0},
    {u"setMaskRegion", WindowForm::Mask, 0},
    {u"removeMaskRegion", WindowForm::RemoveMask, 0},
    {u"setSize", WindowForm::Size, 2},
    {u"setInnerSize", WindowForm::InnerSize, 2},
    {u"setPos", WindowForm::Position, 2},
    {u"setLayerPos", WindowForm::LayerPosition, 2},
    {u"setZoom", WindowForm::Zoom, 2},
    {u"setMinSize", WindowForm::MinSize, 2},
    {u"setMaxSize", WindowForm::MaxSize, 2},
};

class WindowMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const WindowPolicy& policy;
    using Form = WindowForm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    WindowMethod(Vm* vm, const WindowPolicy& policy)
        : tTJSNativeClassMethod(noOp), vm(vm), policy(policy) {}

    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(result) result->Clear();
        // Unlike the instance methods below, WindowImpl's diagnostic
        // never looks up a Window. It also runs for a discarded result.
        if(policy.form == Form::Candidates) {
            if(count < policy.required) return TJS_E_BADPARAMCOUNT;
            tTJSVariant values[5];
            tTJSVariant* fields[5];
            for(tjs_int i = 0; i < 5; ++i) {
                values[i] = static_cast<tjs_int>(args[i]->AsInteger());
                fields[i] = &values[i];
            }
            nativeBindingRequest(vm, u"Window.findFullScreenCandidates", 5, fields);
            return TJS_S_OK;
        }
        tjs_int id;
        const auto status = receiverId(vm, context, u"krkr2-web.HostLifetime.Window.invalidate", id);
        if(TJS_FAILED(status)) return status;
        if(count < policy.required) return TJS_E_BADPARAMCOUNT;

        // An action getter, nested post or synchronous repaint can retire
        // this Window. Retain its owner on the current TJS stack only.
        tTJSVariant owner(context, context), number(id);
        if(policy.form == Form::Action)
            return invokeActionFields(owner, context, policy.name, ttstr(u"action"), result,
                policy.fields, policy.required, count, args);
        if(policy.form == Form::Post) return postWindowInput(vm, number, count, args);

        const tjs_char* operation;
        tTJSVariant first, second, prefix;
        tTJSVariant* fields[] = {&number, &first, &second};
        auto integer = [&](tjs_int index) { return static_cast<tjs_int>(args[index]->AsInteger()); };
        switch(policy.form) {
            case Form::Update:
                // Stock tests slot 1, then converts slot 0. The form ignores
                // the value, but a failed conversion must prevent repaint.
                if(count >= 2 && args[1]->Type() != tvtVoid) integer(0);
                operation = u"Window.update";
                break;
            case Form::Activate: operation = u"Window.activate"; break;
            case Form::RemoveMask: operation = u"Window.removeMaskRegion"; break;
            case Form::Mask:
                first = count && args[0]->Type() != tvtVoid ? integer(0) : 1;
                nativeBindingRequest(vm, u"Window.setMaskRegion", 2, fields);
                return TJS_S_OK;
            case Form::HideCursor:
                first = u"mouseCursorState";
                second = static_cast<tjs_int>(1); // mcsTempHidden
                nativeBindingRequest(vm, u"Window.set", 3, fields);
                return TJS_S_OK;
            case Form::Size: operation = u"Window.resize"; break;
            case Form::InnerSize: operation = u"Window.innerResize"; break;
            case Form::Position: operation = u"Window.position"; break;
            case Form::LayerPosition: operation = u"Window.layerPosition"; break;
            case Form::Zoom: operation = u"Window.zoom"; break;
            case Form::MinSize:
            case Form::MaxSize:
                operation = u"Window.constraints";
                prefix = policy.form == Form::MinSize ? u"min" : u"max";
                break;
            default: return TJS_E_MEMBERNOTFOUND;
        }
        if(policy.required == 2) {
            first = integer(0);
            second = integer(1);
            if(prefix.Type() != tvtVoid) {
                tTJSVariant* constraint[] = {&number, &prefix, &first, &second};
                nativeBindingRequest(vm, operation, 4, constraint);
            } else nativeBindingRequest(vm, operation, 3, fields);
        } else nativeBindingRequest(vm, operation, 1, fields);
        return TJS_S_OK;
    }
};
