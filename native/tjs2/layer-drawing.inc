// LayerIntf.cpp takes the actual variants supplied by the game. Reading an
// argument back through an Array index could invoke a property before native
// conversion. Keep the converted arguments alive through suspended host work.
enum class LayerArguments {
    Integers, Bounds, Rectangle, Color, Text, Gamma, Blur, Load, Province, Save,
    MainCopy, ProvinceCopy, Horizontal, Vertical, Front, Back
};
struct LayerDrawingPolicy {
    const tjs_char* name;
    const tjs_char* operation;
    tjs_int required;
    LayerArguments form = LayerArguments::Integers;
};
constexpr LayerDrawingPolicy layerDrawingMethods[] = {
    {u"setSize", u"Layer.resize", 2},
    {u"setImageSize", u"Layer.resizeImage", 2},
    {u"setSizeToImageSize", u"Layer.resizeToImage", 0},
    {u"setPos", u"Layer.position", 2, LayerArguments::Bounds},
    {u"setImagePos", u"Layer.imagePos", 2},
    {u"setClip", u"Layer.clip", 0, LayerArguments::Rectangle},
    {u"fillRect", u"Layer.fill", 5},
    {u"colorRect", u"Layer.color", 5, LayerArguments::Color},
    {u"drawText", u"Layer.text", 4, LayerArguments::Text},
    {u"saveLayerImage", u"Layer.saveImage", 1, LayerArguments::Save},
    {u"loadImages", u"Layer.image", 1, LayerArguments::Load},
    {u"loadProvinceImage", u"Layer.provinceImage", 1, LayerArguments::Province},
    {u"independMainImage", u"Layer.independImage", 0, LayerArguments::MainCopy},
    {u"independProvinceImage", u"Layer.independImage", 0, LayerArguments::ProvinceCopy},
    {u"adjustGamma", u"Layer.gamma", 0, LayerArguments::Gamma},
    {u"bringToFront", u"Layer.set", 0, LayerArguments::Front},
    {u"bringToBack", u"Layer.set", 0, LayerArguments::Back},
    {u"flipLR", u"Layer.flip", 0, LayerArguments::Horizontal},
    {u"flipUD", u"Layer.flip", 0, LayerArguments::Vertical},
    {u"convertType", u"Layer.convertType", 1},
    {u"doGrayScale", u"Layer.grayscale", 0},
    {u"doBoxBlur", u"Layer.boxBlur", 0, LayerArguments::Blur},
    {u"update", u"Layer.update", 0, LayerArguments::Rectangle},
};

class LayerDrawingMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const LayerDrawingPolicy& policy;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    LayerDrawingMethod(Vm* vm, const LayerDrawingPolicy& policy)
        : tTJSNativeClassMethod(noOp), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(result) result->Clear();
        tjs_int id;
        const auto status = drawingLayerId(vm, context, id);
        if(TJS_FAILED(status)) return status;
        if(count < policy.required) return TJS_E_BADPARAMCOUNT;
        using Form = LayerArguments;
        const auto form = policy.form;
        if(form == Form::Rectangle && count && count < 4) return TJS_E_BADPARAMCOUNT;
        if(form == Form::Gamma && !count) return TJS_S_OK;

        // drawText has the largest packet: id, eleven values and font data.
        constexpr tjs_int capacity = 13;
        tTJSVariant fields[capacity];
        tTJSVariant* inputs[capacity];
        tjs_int used = 0;
        auto push = [&](const tTJSVariant& value) {
            if(used == capacity) TJS_eTJSError(u"Too many Layer drawing fields");
            fields[used] = value;
            inputs[used] = &fields[used];
            ++used;
        };
        auto supplied = [&](tjs_int i) { return i < count && args[i]->Type() != tvtVoid; };
        auto integer = [&](tjs_int i, tjs_int fallback = 0) {
            return supplied(i) ? static_cast<tjs_int>(args[i]->AsInteger()) : fallback;
        };
        auto integers = [&](tjs_int n) {
            for(tjs_int i = 0; i < n; ++i) push(integer(i));
        };
        auto* operation = policy.operation;
        push(id);
        switch(form) {
            case Form::Integers:
                integers(policy.required);
                break;
            case Form::Bounds:
                // The four-argument overload requires both dimensions.
                // Supplying any extra argument selects position only.
                if(count == 4 && supplied(2) && supplied(3)) {
                    operation = u"Layer.bounds";
                    integers(4);
                } else integers(2);
                break;
            case Form::Rectangle:
                if(count) integers(4);
                break;
            case Form::Color:
                integers(5);
                push(integer(5, 255));
                break;
            case Form::Text: {
                integers(2);
                push(ttstr(*args[2]));
                push(integer(3));
                tTJSVariant state, font;
                if(!immediateState(vm, ttstr(u"Layer.state"), fields[0], &state))
                    nativeBindingRequest(vm, u"Layer.state", 1, inputs, &state);
                auto* object = state.AsObjectNoAddRef();
                if(!object) return TJS_E_INVALIDOBJECT;
                const auto read = object->PropGet(TJS_MEMBERMUSTEXIST, u"fontData", nullptr, &font, object);
                if(TJS_FAILED(read)) return read;
                push(font);
                push(integer(4, 255));
                push(static_cast<tjs_int>(!supplied(5) || args[5]->operator bool()));
                for(tjs_int i = 6; i <= 10; ++i) push(integer(i));
                if(immediateText(vm, inputs)) {
                    finishCachedDrawing();
                    return TJS_S_OK;
                }
                break;
            }
            case Form::Gamma:
                for(tjs_int i = 0; i < 9; i += 3) {
                    push(supplied(i) ? args[i]->AsReal() : 1.0);
                    push(integer(i + 1));
                    push(integer(i + 2, 255));
                }
                break;
            case Form::Blur:
                push(integer(0, 1));
                push(integer(1, 1));
                break;
            case Form::Load:
            case Form::Save:
            case Form::Province:
                push(ttstr(*args[0]));
                if(form == Form::Load) push(integer(1, 0x1fffffff)); // clNone
                if(form == Form::Save) push(supplied(1) ? ttstr(*args[1]) : ttstr(u"bmp"));
                break;
            case Form::MainCopy:
            case Form::ProvinceCopy:
                push(form == Form::MainCopy ? u"main" : u"province");
                push(static_cast<tjs_int>(!supplied(0) || args[0]->operator bool()));
                break;
            case Form::Horizontal:
            case Form::Vertical:
                push(static_cast<tjs_int>(form == Form::Horizontal));
                break;
            case Form::Front:
            case Form::Back:
                push(u"order");
                push(form == Form::Front ? 0x7fffffff : 0);
                break;
        }
        nativeBindingRequest(vm, operation, used, inputs, form == Form::Load ? result : nullptr);
        return TJS_S_OK;
    }
};

template <class Method, class Policies>
static tjs_error makeLayerMethod(Vm* vm, const ttstr& name, tTJSVariant* result, const Policies& policies) {
    for(const auto& policy : policies) {
        if(name != policy.name) continue;
        if(result) {
            krkr::NativeOwner<Method> method(new Method(vm, policy));
            *result = tTJSVariant(method.get());
        }
        return TJS_S_OK;
    }
    return TJS_E_MEMBERNOTFOUND;
}
