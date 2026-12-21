// Stock LayerIntf.cpp, input controls and TVP_ACTION_INVOKE_MEMBER.
// All per-call state stays on the suspendable VM stack. In particular a
// nested focus or hit test can enter the same method on another Layer.
enum class LayerInputForm {
    Hit, HitChoice, Cursor, Attention, Focus, Next, Prev, Modal, Unmodal,
    Release, ReleaseTouch, Action, Choice, KeyDown, KeyUp, KeyPress
};

struct LayerInputPolicy {
    const tjs_char* name;
    LayerInputForm form;
    tjs_int required;
    const tjs_char* fields[6] = {}; // Up to five fields and a null terminator.
};

constexpr LayerInputPolicy layerInputMethods[] = {
    {u"getLayerAt", LayerInputForm::Hit, 2},
    {u"onHitTest", LayerInputForm::HitChoice, 3},
    {u"setCursorPos", LayerInputForm::Cursor, 2},
    {u"setAttentionPos", LayerInputForm::Attention, 2},
    {u"focus", LayerInputForm::Focus, 0},
    {u"focusNext", LayerInputForm::Next, 0},
    {u"focusPrev", LayerInputForm::Prev, 0},
    {u"setMode", LayerInputForm::Modal, 0},
    {u"removeMode", LayerInputForm::Unmodal, 0},
    {u"releaseCapture", LayerInputForm::Release, 0},
    {u"releaseTouchCapture", LayerInputForm::ReleaseTouch, 0},
    {u"onClick", LayerInputForm::Action, 2, {u"x", u"y"}},
    {u"onDoubleClick", LayerInputForm::Action, 2, {u"x", u"y"}},
    {u"onMouseDown", LayerInputForm::Action, 4, {u"x", u"y", u"button", u"shift"}},
    {u"onMouseUp", LayerInputForm::Action, 4, {u"x", u"y", u"button", u"shift"}},
    {u"onMouseMove", LayerInputForm::Action, 3, {u"x", u"y", u"shift"}},
    {u"onMouseEnter", LayerInputForm::Action, 0},
    {u"onMouseLeave", LayerInputForm::Action, 0},
    {u"onMouseWheel", LayerInputForm::Action, 4, {u"shift", u"delta", u"x", u"y"}},
    // Web touch events and the second onFocus field may be omitted.
    {u"onTouchDown", LayerInputForm::Action, 0, {u"x", u"y", u"cx", u"cy", u"id"}},
    {u"onTouchMove", LayerInputForm::Action, 0, {u"x", u"y", u"cx", u"cy", u"id"}},
    {u"onTouchUp", LayerInputForm::Action, 0, {u"x", u"y", u"cx", u"cy", u"id"}},
    {u"onFocus", LayerInputForm::Action, 1, {u"blurred", u"direction"}},
    {u"onBlur", LayerInputForm::Action, 1, {u"focused"}},
    {u"onNodeEnabled", LayerInputForm::Action, 0},
    {u"onNodeDisabled", LayerInputForm::Action, 0},
    {u"onPaint", LayerInputForm::Action, 0},
    {u"onTransitionCompleted", LayerInputForm::Action, 2, {u"dest", u"src"}},
    {u"onBeforeFocus", LayerInputForm::Choice, 3, {u"layer", u"blurred", u"direction"}},
    {u"onSearchNextFocusable", LayerInputForm::Choice, 1, {u"layer"}},
    {u"onSearchPrevFocusable", LayerInputForm::Choice, 1, {u"layer"}},
    {u"onKeyDown", LayerInputForm::KeyDown, 3, {u"key", u"shift", u"process"}},
    {u"onKeyUp", LayerInputForm::KeyUp, 3, {u"key", u"shift", u"process"}},
    {u"onKeyPress", LayerInputForm::KeyPress, 2, {u"key", u"process"}},
};

class LayerInputMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const LayerInputPolicy& policy;
    using Form = LayerInputForm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }

    template <std::size_t N>
    void send(const tjs_char* operation, tTJSVariant (&fields)[N], tTJSVariant* result = nullptr) const {
        tTJSVariant* inputs[N];
        for(std::size_t i = 0; i < N; ++i) inputs[i] = &fields[i];
        nativeBindingRequest(vm, operation, N, inputs, result);
    }

    tjs_error notify(iTJSDispatch2* receiver, tjs_int id, tTJSVariant* result,
                     tjs_int count, tTJSVariant** args) const {
        tTJSVariant number(id), state, action;
        if(!immediateState(vm, ttstr(u"Layer.state"), number, &state)) {
            tTJSVariant* input = &number;
            nativeBindingRequest(vm, u"Layer.state", 1, &input, &state);
        }
        auto* data = state.AsObjectNoAddRef();
        if(!data) return TJS_E_INVALIDOBJECT;
        const auto status = data->PropGet(TJS_MEMBERMUSTEXIST, u"actionOwner", nullptr, &action, data);
        if(TJS_FAILED(status)) return status;
        return invokeActionFields(action, receiver, policy.name, ttstr(u"action"), result,
            policy.fields, policy.required, count, args);
    }
public:
    LayerInputMethod(Vm* vm, const LayerInputPolicy& policy)
        : tTJSNativeClassMethod(noOp), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(result) result->Clear();
        tjs_int id;
        const auto status = drawingLayerId(vm, context, id);
        if(TJS_FAILED(status)) return status;
        if(count < policy.required) return TJS_E_BADPARAMCOUNT;
        auto integer = [&](tjs_int i) { return static_cast<tjs_int>(args[i]->AsInteger()); };
        auto truth = [&](tjs_int i) { return static_cast<tjs_int>(i < count && args[i]->operator bool()); };
        const auto form = policy.form;
        switch(form) {
            case Form::Hit: {
                const auto exclude = truth(2), disabled = truth(3);
                tTJSVariant fields[] = {id, integer(0), integer(1), exclude, disabled};
                // Even a discarded result must run onHitTest.
                send(u"Input.hit", fields, result);
                break;
            }
            case Form::HitChoice: {
                // No action event and no conversion of x or y.
                tTJSVariant fields[] = {id, truth(2)};
                send(u"Input.hitChoice", fields);
                break;
            }
            case Form::Cursor:
            case Form::Attention: {
                tTJSVariant fields[] = {id, integer(0), integer(1)};
                send(form == Form::Cursor ? u"Layer.setCursorPos" : u"Layer.setAttentionPos", fields);
                break;
            }
            case Form::Focus: {
                tTJSVariant fields[] = {id, count ? truth(0) : 1};
                send(u"Input.focus", fields, result);
                break;
            }
            case Form::Next:
            case Form::Prev: {
                tTJSVariant fields[] = {static_cast<tjs_int>(form == Form::Next), id};
                send(u"Input.moveFocus", fields, result);
                break;
            }
            case Form::Modal:
            case Form::Unmodal: {
                tTJSVariant fields[] = {id, static_cast<tjs_int>(form == Form::Modal)};
                send(u"Input.mode", fields);
                break;
            }
            case Form::Release: {
                tTJSVariant fields[] = {id};
                send(u"Input.release", fields);
                break;
            }
            case Form::ReleaseTouch: {
                tTJSVariant fields[] = {id, count ? args[0]->AsInteger() : 0};
                send(u"Input.release", fields);
                break;
            }
            case Form::Action:
                return notify(context, id, result, count, args);
            case Form::Choice:
            case Form::KeyDown:
            case Form::KeyUp:
            case Form::KeyPress: {
                // The action can suspend, reenter, or invalidate the target.
                // Its answer survives the subsequent default processing.
                tTJSVariant receiver(context, context);
                const auto called = notify(context, id, result, count, args);
                if(TJS_FAILED(called)) return called;
                tjs_int current;
                if(TJS_FAILED(drawingLayerId(vm, context, current)) || current != id) return TJS_S_OK;
                if(form == Form::Choice) {
                    tTJSVariant source(static_cast<tjs_int>(0));
                    if(args[0]->Type() != tvtVoid && args[0]->AsObjectClosureNoAddRef().Object &&
                       !immediateNative(vm, *args[0], &source, NativeLookup::LayerId))
                        nativeBindingRequest(vm, u"Layer.source", 1, args, &source);
                    tTJSVariant fields[] = {id, source};
                    send(u"Input.choice", fields);
                } else if(form == Form::KeyPress) {
                    if(truth(1)) {
                        tTJSVariant fields[] = {id, u"text", ttstr(*args[0])};
                        send(u"Input.defaultKey", fields);
                    }
                } else if(truth(2)) {
                    tTJSVariant fields[] = {id, form == Form::KeyDown ? u"down" : u"up", integer(0), integer(1)};
                    send(u"Input.defaultKey", fields);
                }
                break;
            }
        }
        return TJS_S_OK;
    }
};
