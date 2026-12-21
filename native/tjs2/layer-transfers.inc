// LayerIntf.cpp 2.32: consume the original TJS variants. In particular,
// indexing a rest-argument Array here could evaluate a property getter.
enum class LayerTransferForm { Assign, Before, Behind, Rect, Stretch, Affine };
enum class LayerTransferMode : tjs_int { Copy = 0, Blend = 1, Pile = 2, Auto = 128 };

struct LayerTransferPolicy {
    const tjs_char* name;
    const tjs_char* operation;
    LayerTransferForm form;
    LayerTransferMode mode = LayerTransferMode::Copy;
};

constexpr LayerTransferPolicy layerTransferMethods[] = {
    {u"assignImages", u"Layer.assignImages", LayerTransferForm::Assign},
    {u"moveBefore", u"Layer.move", LayerTransferForm::Before},
    {u"moveBehind", u"Layer.move", LayerTransferForm::Behind},
    {u"copyRect", u"Layer.copy", LayerTransferForm::Rect},
    {u"piledCopy", u"Layer.piledCopy", LayerTransferForm::Rect},
    {u"pileRect", u"Layer.operate", LayerTransferForm::Rect, LayerTransferMode::Pile},
    {u"blendRect", u"Layer.operate", LayerTransferForm::Rect, LayerTransferMode::Blend},
    {u"operateRect", u"Layer.operate", LayerTransferForm::Rect, LayerTransferMode::Auto},
    {u"stretchCopy", u"Layer.stretch", LayerTransferForm::Stretch},
    {u"stretchPile", u"Layer.stretchOperate", LayerTransferForm::Stretch, LayerTransferMode::Pile},
    {u"stretchBlend", u"Layer.stretchOperate", LayerTransferForm::Stretch, LayerTransferMode::Blend},
    {u"operateStretch", u"Layer.stretchOperate", LayerTransferForm::Stretch, LayerTransferMode::Auto},
    {u"affineCopy", u"Layer.affineCopy", LayerTransferForm::Affine},
    {u"affinePile", u"Layer.affine", LayerTransferForm::Affine, LayerTransferMode::Pile},
    {u"affineBlend", u"Layer.affine", LayerTransferForm::Affine, LayerTransferMode::Blend},
    {u"operateAffine", u"Layer.affine", LayerTransferForm::Affine, LayerTransferMode::Auto},
};

class LayerTransferMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const LayerTransferPolicy& policy;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }

    // Keep all values on the resumable stack, including during a nested
    // onPaint for piledCopy. Never retain bitmap or native object pointers.
    template <std::size_t N>
    void send(tTJSVariant (&fields)[N]) const {
        tTJSVariant* inputs[N];
        for(std::size_t i = 0; i < N; ++i) inputs[i] = &fields[i];
        nativeBindingRequest(vm, policy.operation, N, inputs);
    }
public:
    LayerTransferMethod(Vm* vm, const LayerTransferPolicy& policy)
        : tTJSNativeClassMethod(noOp), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(result) result->Clear();
        tjs_int id;
        const auto status = drawingLayerId(vm, context, id);
        if(TJS_FAILED(status)) return status;

        using Form = LayerTransferForm;
        using Mode = LayerTransferMode;
        const auto form = policy.form;
        const auto required = form == Form::Rect ? 7 : form == Form::Stretch ? 9 : form == Form::Affine ? 12 : 1;
        if(count < required) return TJS_E_BADPARAMCOUNT;

        // Source is the closure's Object, not its ObjThis. Preserve TJS's
        // conversion error for numbers, and TVPSpecifyLayer for non-Layers.
        const auto index = form == Form::Rect ? 2 : form == Form::Stretch ? 4 : 0;
        args[index]->AsObjectClosureNoAddRef();
        tTJSVariant source;
        if(!immediateNative(vm, *args[index], &source, NativeLookup::LayerId))
            nativeBindingRequest(vm, u"Layer.source", 1, args + index, &source);

        const bool copy = policy.mode == Mode::Copy, custom = policy.mode == Mode::Auto;
        const auto legacy = static_cast<tjs_int>(!copy && !custom);
        auto supplied = [&](tjs_int i) { return i < count && args[i]->Type() != tvtVoid; };
        auto integer = [&](tjs_int i, tjs_int fallback = 0) {
            return supplied(i) ? static_cast<tjs_int>(args[i]->AsInteger()) : fallback;
        };
        auto mode = [&](tjs_int i) {
            const auto value = static_cast<tjs_int>(policy.mode);
            return custom ? integer(i, value) : value;
        };
        // The old holdAlpha parameter is inspected for presence only. This
        // dispatch may synchronously change the source, destroy either Layer
        // or throw. The final host request resolves the current layers by id.
        auto warn = [&](tjs_int position) {
            if(!supplied(position - 1)) return;
            tTJSVariant method(ttstr(u"Layer.") + policy.name), number{ttstr(position)};
            tTJSVariant* inputs[] = {&method, &number};
            nativeBindingRequest(vm, u"Layer.deprecatedAlpha", 2, inputs);
        };

        switch(form) {
            case Form::Assign: {
                tTJSVariant fields[] = {id, source};
                send(fields);
                break;
            }
            case Form::Before:
            case Form::Behind: {
                tTJSVariant fields[] = {id, source, static_cast<tjs_int>(form == Form::Before)};
                send(fields);
                break;
            }
            case Form::Rect: {
                const auto sx = integer(3), sy = integer(4), sw = integer(5), sh = integer(6);
                if(copy) {
                    tTJSVariant fields[] = {id, integer(0), integer(1), source, sx, sy, sw, sh};
                    send(fields);
                } else {
                    // Rect converts mode before logging, destination and opacity after.
                    const auto blend = mode(7);
                    warn(custom ? 10 : 9);
                    tTJSVariant fields[] = {id, integer(0), integer(1), source, sx, sy, sw, sh,
                        blend, integer(custom ? 8 : 7, 255), legacy};
                    send(fields);
                }
                break;
            }
            case Form::Stretch: {
                const auto dx = integer(0), dy = integer(1), dw = integer(2), dh = integer(3);
                const auto sx = integer(5), sy = integer(6), sw = integer(7), sh = integer(8);
                const auto blend = mode(9), opacity = copy ? 255 : integer(custom ? 10 : 9, 255);
                const auto filterIndex = copy ? 9 : custom ? 11 : 10;
                const auto filter = integer(filterIndex);
                if(legacy) warn(12);
                // The stock signature ends at filter. Accept the Web
                // coefficient extension for numbers and numeric strings,
                // without dereferencing or converting a trailing object.
                double coefficient = -1.0;
                if(!legacy && supplied(filterIndex + 1)) {
                    const auto* extra = args[filterIndex + 1];
                    if(extra->Type() != tvtObject && extra->Type() != tvtOctet)
                        coefficient = extra->AsReal();
                }
                if(copy) {
                    tTJSVariant fields[] = {id, dx, dy, dw, dh, source, sx, sy, sw, sh, filter, coefficient};
                    send(fields);
                } else {
                    tTJSVariant fields[] = {id, dx, dy, dw, dh, source, sx, sy, sw, sh,
                        filter, coefficient, blend, opacity, legacy};
                    send(fields);
                }
                break;
            }
            case Form::Affine: {
                const auto sx = integer(1), sy = integer(2), sw = integer(3), sh = integer(4);
                const auto opacity = copy ? 255 : integer(custom ? 13 : 12, 255);
                const auto filter = integer(copy ? 12 : custom ? 14 : 13);
                const auto clear = copy ? integer(13) : 0;
                // Affine converts mode, matrix flag and the six reals after logging.
                if(!copy) warn(custom ? 16 : 15);
                const auto blend = mode(12);
                tTJSVariant fields[] = {id, source, sx, sy, sw, sh,
                    static_cast<tjs_int>(args[5]->operator bool()),
                    args[6]->AsReal(), args[7]->AsReal(), args[8]->AsReal(),
                    args[9]->AsReal(), args[10]->AsReal(), args[11]->AsReal(),
                    filter, blend, opacity, clear, legacy};
                send(fields);
                break;
            }
        }
        return TJS_S_OK;
    }
};
