// LayerIntf.cpp: beginTransition and stopTransition. Keep the original
// variants on the suspendable stack, including across nested option reads.
struct LayerTransitionPolicy {
    const tjs_char* name;
    bool begin;
};

constexpr LayerTransitionPolicy layerTransitionMethods[] = {
    {u"beginTransition", true},
    {u"stopTransition", false},
};

class LayerTransitionMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    bool begin;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    LayerTransitionMethod(Vm* vm, const LayerTransitionPolicy& policy)
        : tTJSNativeClassMethod(noOp), vm(vm), begin(policy.begin) {}

    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* context) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, context);
        if(result) result->Clear();
        tjs_int id;
        const auto status = drawingLayerId(vm, context, id);
        if(TJS_FAILED(status)) return status;
        tTJSVariant destination(id);
        if(!begin) {
            tTJSVariant* input = &destination;
            nativeBindingRequest(vm, u"Transition.stop", 1, &input);
            return TJS_S_OK;
        }
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        const ttstr name(*args[0]);
        auto supplied = [&](tjs_int i) { return i < count && args[i]->Type() != tvtVoid; };
        tTJSVariant handler(name), children(static_cast<tjs_int>(!supplied(1) || args[1]->operator bool()));
        // The source uses Object, even for an extracted closure with a
        // different ObjThis. Validate it before converting the options.
        if(!supplied(2) || !args[2]->AsObjectClosureNoAddRef().Object)
            TJS_eTJSError(krkr::formatTvpMessage(u"TVPSpecifyLayer", nullptr, 0));
        tTJSVariant owner(context, context), layer(*args[2]), source;
        if(!immediateNative(vm, layer, &source, NativeLookup::LayerId)) {
            tTJSVariant* input = &layer;
            nativeBindingRequest(vm, u"Layer.transitionSource", 1, &input, &source);
        }
        tTJSVariant options(static_cast<iTJSDispatch2*>(nullptr));
        if(supplied(3)) {
            args[3]->AsObjectClosureNoAddRef();
            options = *args[3];
        }

        // Reject an active, mutual or unknown transition before any getter.
        // The provider receives dimensions after the common options, but
        // before time, direction or rule can change the layers again.
        tTJSVariant* endpoints[] = {&destination, &handler, &children, &source};
        nativeBindingRequest(vm, u"Transition.check", 4, endpoints);
        krkr::ExecutionFrame delegation(2);
        tTJSVariant selfupdate, clock, geometry, duration, vague, rule, from, stay;
        readTransitionOption(options, u"selfupdate", &selfupdate);
        readTransitionOption(options, u"callback", &clock);
        nativeBindingRequest(vm, u"Transition.geometry", 4, endpoints, &geometry);
        const auto& values = bindingArray(geometry);
        if(values.size() != 3) return TJS_E_INVALIDPARAM;
        tTJSVariant width(values[0]), height(values[1]), type(values[2]);
        readTransitionOption(options, u"time", &duration);
        if(name == u"universal") {
            readTransitionOption(options, u"vague", &vague);
            readTransitionOption(options, u"rule", &rule);
        } else if(name == u"scroll") {
            readTransitionOption(options, u"from", &from);
            readTransitionOption(options, u"stay", &stay);
        }

        // The host retains this one dictionary and binds canonical owners
        // before returning. Never expose the supplied context to completion.
        tTJSVariant state, destKey(u"destination"), srcKey(u"source"), clockKey(u"callback");
        tTJSVariant* fields[] = {&destKey, &owner, &srcKey, &layer, &clockKey, &clock};
        const auto created = builtinContainer(false, 6, 6, fields, &state);
        if(TJS_FAILED(created)) return created;
        tTJSVariant* inputs[] = {&destination, &handler, &children, &source, &duration, &vague, &rule,
            &from, &stay, &selfupdate, &clock, &state, &width, &height, &type};
        nativeBindingRequest(vm, u"Transition.begin", 15, inputs);
        return TJS_S_OK;
    }
};
