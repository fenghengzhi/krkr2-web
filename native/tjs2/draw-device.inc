// PassThroughDrawDevice.cpp creates the device with the native instance.
// A derived constructor may use it before (or without) a super call. Bind
// its opaque host identity on the first call with an actual TJS receiver.
class DrawDeviceInstance final : public tTJSNativeInstance {
    Vm* vm;
    tjs_int64 id = 0;
    bool retired = false, creating = false;
public:
    explicit DrawDeviceInstance(Vm* vm) : vm(vm) {}
    bool belongsTo(Vm* context) const { return vm == context; }
    void Invalidate() override { retired = true; id = 0; } // HostLifetime retires the renderer.
    tjs_error Construct(tjs_int, tTJSVariant**, iTJSDispatch2* receiver) override {
        if(retired || creating || shuttingDown) return TJS_E_INVALIDOBJECT;
        if(id) return TJS_S_OK;
        creating = true;
        struct Scope { bool& flag; ~Scope() { flag = false; } } scope{creating};
        tTJSVariant owner(receiver, receiver), response;
        tTJSVariant* input[] = {&owner};
        nativeBindingRequest(vm, u"DrawDevice.create", 1, input, &response);
        if(retired) return TJS_E_INVALIDOBJECT;
        if(response.Type() != tvtInteger || response.AsInteger() < 1)
            TJS_eTJSError(u"Invalid draw device identity");
        id = response.AsInteger();
        return TJS_S_OK;
    }
    tjs_error invoke(iTJSDispatch2* receiver, const tjs_char* operation, tTJSVariant* result,
                     const tTJSVariant* preference) {
        const auto status = Construct(0, nullptr, receiver);
        if(TJS_FAILED(status) || !operation) return status;
        tTJSVariant number(id), owner(receiver, receiver), hint;
        if(preference) hint = static_cast<tjs_int>(*preference);
        tTJSVariant* args[] = {&number, &owner, &hint};
        nativeBindingRequest(vm, operation, preference ? 3 : 2, args, result);
        return TJS_S_OK;
    }
};

struct DrawDeviceBinding {
    Vm* vm;
    tjs_int32 classId;
    tjs_error call(iTJSDispatch2* receiver, const tjs_char* operation,
                   tTJSVariant* result = nullptr, const tTJSVariant* preference = nullptr) const {
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        const auto* object = dynamic_cast<tTJSCustomObject*>(receiver);
        if(object && !object->IsLifetimeValid()) return TJS_E_INVALIDOBJECT;
        iTJSNativeInstance* native = nullptr;
        if(!receiver || TJS_FAILED(receiver->NativeInstanceSupport(TJS_NIS_GETINSTANCE, classId, &native)))
            return TJS_E_NATIVECLASSCRASH;
        auto* device = dynamic_cast<DrawDeviceInstance*>(native);
        if(!device || !device->belongsTo(vm)) return TJS_E_NATIVECLASSCRASH;
        return device->invoke(receiver, operation, result, preference);
    }
};

template<class Base>
class DrawDeviceMethod final : public Base {
    DrawDeviceBinding binding;
    const tjs_char* operation;
public:
    DrawDeviceMethod(DrawDeviceBinding binding, const tjs_char* operation)
        : Base(nullptr), binding(binding), operation(operation) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return Base::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        return binding.call(receiver, operation);
    }
};

class DrawDeviceProperty final : public tTJSNativeClassProperty {
    DrawDeviceBinding binding;
    const tjs_char* getter;
    const tjs_char* setter;
    tjs_int constant;
public:
    DrawDeviceProperty(DrawDeviceBinding binding, const tjs_char* getter, const tjs_char* setter = nullptr,
                       tjs_int constant = 0)
        : tTJSNativeClassProperty(nullptr, nullptr), binding(binding), getter(getter), setter(setter), constant(constant) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, receiver);
        if(!result) return TJS_E_FAIL;
        if(getter) return binding.call(receiver, getter, result);
        *result = constant;
        return TJS_S_OK;
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, receiver);
        if(!setter) return TJS_E_ACCESSDENYED;
        if(!input) return TJS_E_FAIL;
        return binding.call(receiver, setter, nullptr, input);
    }
};

class DrawDeviceClass final : public tTJSNativeClass {
    DrawDeviceBinding binding;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit DrawDeviceClass(Vm* vm) : tTJSNativeClass(u"PassThroughDrawDevice"),
        binding{vm, TJSRegisterNativeClass(u"PassThroughDrawDevice")} {
        SetClassID(binding.classId);
        const auto* name = u"PassThroughDrawDevice";
        RegisterNCM(name, new DrawDeviceMethod<tTJSNativeClassConstructor>(binding, nullptr), name, nitMethod);
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(noOp), name, nitMethod);
        RegisterNCM(u"recreate", new DrawDeviceMethod<tTJSNativeClassMethod>(binding, u"DrawDevice.recreate"), name, nitMethod);
        RegisterNCM(u"interface", new DrawDeviceProperty(binding, u"DrawDevice.interface"), name, nitProperty);
        RegisterNCM(u"drawer", new DrawDeviceProperty(binding, u"DrawDevice.drawer"), name, nitProperty);
        RegisterNCM(u"preferredDrawer", new DrawDeviceProperty(binding, u"DrawDevice.preferred", u"DrawDevice.prefer"),
                    name, nitProperty);
        tjs_int value = 0;
        for(const auto* key : {u"dtNone", u"dtDrawDib", u"dtDBGDI", u"dtDBDD", u"dtDBD3D"})
            RegisterNCM(key, new DrawDeviceProperty(binding, nullptr, nullptr, value++), name, nitProperty);
    }
    iTJSNativeInstance* CreateNativeInstance() override { return new DrawDeviceInstance(binding.vm); }
};
