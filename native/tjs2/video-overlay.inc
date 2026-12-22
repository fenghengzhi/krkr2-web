// VideoOvlIntf.cpp registers the player with the closure's Object, but calls
// action with its ObjThis. The host observes the actual Window and retains
// it in HostLifetime. Keep a distinct script context on the VM side only.
class VideoInstance final : public tTJSNativeInstance {
    NativeStateValue context;
    bool initialized = false;
public:
    explicit VideoInstance(Vm* vm) : context(vm) {}
    void bind(const tTJSVariantClosure& window) {
        if(initialized) return;
        if(window.ObjThis && window.ObjThis != window.Object) context.value = tTJSVariant(window.ObjThis);
        initialized = true;
    }
    void bindAction(tTJSVariant& window) const {
        if(context.value.Type() == tvtObject && window.Type() == tvtObject && window.AsObjectNoAddRef())
            window.ChangeClosureObjThis(context.value.AsObjectNoAddRef());
    }
    void Invalidate() override { context.value.Clear(); }
};

static tjs_error videoReceiver(iTJSDispatch2* receiver, VideoInstance** instance = nullptr) {
    const auto* object = dynamic_cast<tTJSCustomObject*>(receiver);
    if(shuttingDown || (object && !object->IsLifetimeValid())) return TJS_E_INVALIDOBJECT;
    iTJSNativeInstance* slot = nullptr;
    const auto id = TJSFindNativeClassID(u"VideoOverlay");
    if(!receiver || id < 0 || TJS_FAILED(receiver->NativeInstanceSupport(TJS_NIS_GETINSTANCE, id, &slot)))
        return TJS_E_NATIVECLASSCRASH;
    auto* video = dynamic_cast<VideoInstance*>(slot);
    if(!video) return TJS_E_NATIVECLASSCRASH;
    if(instance) *instance = video;
    return TJS_S_OK;
}

class VideoConstructor final : public tTJSNativeClassConstructor {
    Vm* vm;
public:
    explicit VideoConstructor(Vm* vm) : tTJSNativeClassConstructor(nullptr), vm(vm) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassConstructor::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        VideoInstance* instance = nullptr;
        const auto status = videoReceiver(receiver, &instance);
        if(TJS_FAILED(status)) return status;
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        tTJSVariant action(*args[0]), owner(receiver, receiver), id;
        const auto closure = action.AsObjectClosureNoAddRef();
        tTJSVariant window(closure.Object, closure.ObjThis ? closure.Object : nullptr);
        tTJSVariant* fields[] = {&owner, &window};
        nativeBindingRequest(vm, u"Video.create", 2, fields, &id);
        instance->bind(closure);
        // Writable for existing Web scripts. Never read it back for routing.
        return receiver->PropSet(TJS_MEMBERENSURE | TJS_IGNOREPROP, u"__videoId", nullptr, &id, receiver);
    }
};

// Retain the receiver for a single call. An immediate callback can close,
// reopen or invalidate it, or invoke the same method on a different movie.
class VideoTarget {
    Vm* vm;
    tTJSVariant owner, id;

    static tTJSVariant field(iTJSDispatch2* object, const tjs_char* key) {
        tTJSVariant value;
        const auto status = object->PropGet(TJS_MEMBERMUSTEXIST | TJS_IGNOREPROP, key, nullptr, &value, object);
        if(TJS_FAILED(status)) TJSThrowFrom_tjs_error(status, key);
        return value;
    }
public:
    VideoTarget(Vm* vm, iTJSDispatch2* receiver) : vm(vm), owner(receiver, receiver) {
        if(!immediateNative(vm, owner, &id, NativeLookup::VideoId)) {
            tTJSVariant* args[] = {&owner};
            nativeBindingRequest(vm, u"Video.identity", 1, args, &id);
        }
    }

    tTJSVariant run(const tjs_char* operation, tTJSVariant first = {}, tTJSVariant second = {}) {
        tTJSVariant method(operation), reply;
        tTJSVariant* args[] = {&id, &method, &first, &second};
        nativeBindingRequest(vm, u"Video.call", 4, args, &reply);
        auto* object = reply.AsObjectNoAddRef();
        if(!object) TJS_eTJSError(u"Missing video reply");
        auto callbacks = field(object, u"callbacks");
        auto picture = field(object, u"picture");
        if(!bindingArray(callbacks).empty()) {
            tTJSVariant immediate(1);
            tTJSVariant* events[] = {&owner, &callbacks, &immediate};
            nativeBindingRequest(vm, u"Video.dispatchCallbacks", 3, events);
        }
        if(picture.operator bool()) {
            tTJSVariant* draw[] = {&id, &picture};
            nativeBindingRequest(vm, u"Video.present", 2, draw);
        }
        return field(object, u"value");
    }

    void geometry(const tjs_char* name, tjs_int count, tTJSVariant** args) {
        tTJSVariant method(name), values[4];
        tTJSVariant* fields[6] = {&id, &method};
        for(tjs_int i = 0; i < count; ++i) {
            values[i] = static_cast<tjs_int>(args[i]->AsInteger());
            fields[i + 2] = &values[i];
        }
        nativeBindingRequest(vm, u"Video.geometry", count + 2, fields);
    }

    // VideoOvlIntf takes a Layer from the source Object. Unlike a Window,
    // a Layer has no associated action closure and reads back bound to itself.
    static tTJSVariant layerOwner(const tTJSVariant& input) {
        auto* object = input.AsObjectClosureNoAddRef().Object;
        return tTJSVariant(object, object);
    }
    void mixing(const tTJSVariant& input) {
        tTJSVariant source = layerOwner(input);
        tTJSVariant* fields[] = {&id, &source};
        nativeBindingRequest(vm, u"Video.mixingLayer", 2, fields);
    }

    void layer(tjs_int index, tTJSVariant* result, const tTJSVariant* input = nullptr) {
        tTJSVariant channel(index), source;
        if(input) source = layerOwner(*input);
        tTJSVariant* fields[] = {&id, &channel, &source};
        nativeBindingRequest(vm, input ? u"Video.layer" : u"Video.layerGet", input ? 3 : 2, fields, result);
    }
};

enum class VideoForm { Transport, Open, Prepare, Geometry, Segment, CancelSegment, Period,
                       CancelPeriod, AudioStream, Mix, ResetMix, Action };
using VideoPolicy = InputMethodPolicy<VideoForm>;
constexpr VideoPolicy videoMethods[] = {
    {u"open", VideoForm::Open, 1}, {u"close", VideoForm::Transport, 0},
    {u"play", VideoForm::Transport, 0}, {u"stop", VideoForm::Transport, 0},
    {u"pause", VideoForm::Transport, 0}, {u"rewind", VideoForm::Transport, 0},
    {u"prepare", VideoForm::Prepare, 0},
    {u"setPos", VideoForm::Geometry, 2}, {u"setSize", VideoForm::Geometry, 2},
    {u"setBounds", VideoForm::Geometry, 4},
    {u"setSegmentLoop", VideoForm::Segment, 2}, {u"cancelSegmentLoop", VideoForm::CancelSegment, 0},
    {u"setPeriodEvent", VideoForm::Period, 0}, {u"cancelPeriodEvent", VideoForm::CancelPeriod, 0},
    {u"selectAudioStream", VideoForm::AudioStream, 1}, {u"setMixingLayer", VideoForm::Mix, 1},
    {u"resetMixingLayer", VideoForm::ResetMix, 0},
    {u"onStatusChanged", VideoForm::Action, 1, {u"status"}},
    {u"onPeriod", VideoForm::Action, 1, {u"reason"}},
    {u"onFrameUpdate", VideoForm::Action, 1, {u"frame"}},
    {u"onCallbackCommand", VideoForm::Action, 2, {u"command", u"arg"}},
};

class VideoMethod final : public tTJSNativeClassMethod {
    Vm* vm;
    const VideoPolicy& policy;
    using Form = VideoForm;
public:
    VideoMethod(Vm* vm, const VideoPolicy& policy) : tTJSNativeClassMethod(nullptr), vm(vm), policy(policy) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        VideoInstance* instance = nullptr;
        const auto status = videoReceiver(receiver, &instance);
        if(TJS_FAILED(status)) return status;
        if(policy.form == Form::Action) {
            tTJSVariant owner(receiver, receiver), window;
            tTJSVariant* fields[] = {&owner};
            nativeBindingRequest(vm, u"Video.window", 1, fields, &window);
            instance->bindAction(window);
            return invokeActionFields(window, receiver, policy.name, ttstr(u"action"), result,
                                      policy.fields, policy.required, count, args);
        }
        krkr::ExecutionFrame delegation(2);
        VideoTarget movie(vm, receiver);
        if(count < policy.required) return TJS_E_BADPARAMCOUNT;
        switch(policy.form) {
            case Form::Open: {
                // Failed ttstr conversion must leave the previous movie live.
                const ttstr name(*args[0]);
                movie.run(u"close");
                movie.run(u"open", name);
                break;
            }
            case Form::Transport: movie.run(policy.name); break;
            case Form::Prepare:
                if(movie.run(u"canPrepare").operator bool()) {
                    movie.run(u"pause");
                    movie.run(u"prepareRewind");
                    movie.run(u"prepareArm");
                    movie.run(u"play");
                }
                break;
            case Form::Geometry: movie.geometry(policy.name, policy.required, args); break;
            case Form::Segment: {
                const auto first = args[0]->AsInteger();
                movie.run(u"segment", first, args[1]->AsInteger());
                break;
            }
            case Form::CancelSegment: movie.run(u"segment", -1, -1); break;
            case Form::Period:
                // No argument cancels. Two or more leave the cue unchanged.
                if(count < 2) movie.run(u"set", u"periodEventFrame", count ? args[0]->AsInteger() : -1);
                break;
            case Form::CancelPeriod: movie.run(u"set", u"periodEventFrame", -1); break;
            case Form::AudioStream: movie.run(u"audioStream", args[0]->AsInteger()); break;
            case Form::Mix: movie.mixing(*args[0]); break;
            case Form::ResetMix: movie.mixing(tTJSVariant(static_cast<iTJSDispatch2*>(nullptr))); break;
            case Form::Action: break;
        }
        return TJS_S_OK;
    }
};

enum class VideoField { ReadOnly, Integer, Boolean, Real, Geometry, Visibility,
                        Layer1, Layer2, AudioStream, VideoStream, Color };

class VideoProperty final : public tTJSNativeClassProperty {
    Vm* vm;
    const tjs_char* key;
    VideoField kind;
    const tjs_char* range;
public:
    VideoProperty(Vm* vm, const tjs_char* key, VideoField kind, const tjs_char* range = nullptr)
        : tTJSNativeClassProperty(nullptr, nullptr), vm(vm), key(key), kind(kind), range(range) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, receiver);
        const auto status = videoReceiver(receiver);
        if(TJS_FAILED(status)) return status;
        if(!result) return TJS_E_FAIL;
        VideoTarget movie(vm, receiver);
        if(kind == VideoField::Layer1 || kind == VideoField::Layer2)
            movie.layer(kind == VideoField::Layer2, result);
        else if(kind == VideoField::Color)
            *result = movie.run(u"colorGet", key, range ? range : u"");
        else *result = movie.run(u"get", key);
        return TJS_S_OK;
    }

    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, receiver);
        if(kind == VideoField::ReadOnly || range) return TJS_E_ACCESSDENYED;
        const auto status = videoReceiver(receiver);
        if(TJS_FAILED(status)) return status;
        if(!input) return TJS_E_FAIL;
        krkr::ExecutionFrame delegation(2);
        VideoTarget movie(vm, receiver);
        switch(kind) {
            case VideoField::Layer1:
            case VideoField::Layer2: movie.layer(kind == VideoField::Layer2, nullptr, input); break;
            case VideoField::Geometry:
            case VideoField::Visibility: {
                tTJSVariant value(kind == VideoField::Visibility
                    ? static_cast<tjs_int>(input->operator bool()) : static_cast<tjs_int>(input->AsInteger()));
                tTJSVariant* args[] = {&value};
                movie.geometry(key, 1, args);
                break;
            }
            case VideoField::Color: movie.run(u"colorSet", key, input->AsReal()); break;
            case VideoField::AudioStream: movie.run(u"audioStream", input->AsInteger()); break;
            case VideoField::VideoStream: movie.run(u"videoStream", input->AsInteger()); break;
            case VideoField::Boolean: movie.run(u"set", key, static_cast<tjs_int>(input->operator bool())); break;
            case VideoField::Real: movie.run(u"set", key, input->AsReal()); break;
            // The host narrows frame numbers and RGB to 32 bits, but keeps
            // the full position. Do not pass integer settings through double.
            case VideoField::Integer: movie.run(u"set", key, input->AsInteger()); break;
            case VideoField::ReadOnly: break;
        }
        return TJS_S_OK;
    }
};

class VideoOverlayClass final : public tTJSNativeClass {
    Vm* vm;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit VideoOverlayClass(Vm* vm) : tTJSNativeClass(u"VideoOverlay"), vm(vm) {
        SetClassID(TJSRegisterNativeClass(u"VideoOverlay"));
        RegisterNCM(u"VideoOverlay", new VideoConstructor(vm), u"VideoOverlay", nitMethod);
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(noOp), u"VideoOverlay", nitMethod);
        for(const auto& policy : videoMethods)
            RegisterNCM(policy.name, new VideoMethod(vm, policy), u"VideoOverlay", nitMethod);

        const auto property = [this, vm](const tjs_char* name, VideoField kind, const tjs_char* key = nullptr) {
            RegisterNCM(name, new VideoProperty(vm, key ? key : name, kind), u"VideoOverlay", nitProperty);
        };
        property(u"layer1", VideoField::Layer1);
        property(u"layer2", VideoField::Layer2);
        for(const auto* field : {u"left", u"top", u"width", u"height"}) property(field, VideoField::Geometry);
        property(u"visible", VideoField::Visibility);
        property(u"loop", VideoField::Boolean);
        for(const auto* field : {u"mode", u"position", u"frame", u"audioVolume", u"audioBalance",
                                 u"periodEventFrame", u"mixingMovieBGColor"}) property(field, VideoField::Integer);
        property(u"playRate", VideoField::Real);
        property(u"mixingMovieAlpha", VideoField::Real);
        property(u"enabledAudioStream", VideoField::AudioStream);
        property(u"enabledVideoStream", VideoField::VideoStream);
        // As in 2.32, leave "status" available to game subclasses.
        property(u"__videoStatus", VideoField::ReadOnly, u"status");
        for(const auto* field : {u"originalWidth", u"originalHeight", u"fps", u"numberOfFrame", u"totalTime",
                                 u"numberOfAudioStream", u"numberOfVideoStream", u"segmentLoopStartFrame",
                                 u"segmentLoopEndFrame"}) property(field, VideoField::ReadOnly);
        for(const auto* control : {u"brightness", u"contrast", u"hue", u"saturation"}) {
            property(control, VideoField::Color);
            for(const auto* range : {u"RangeMin", u"RangeMax", u"DefaultValue", u"StepSize"}) {
                const ttstr name = ttstr(control) + range;
                RegisterNCM(name.c_str(), new VideoProperty(vm, control, VideoField::Color, range),
                            u"VideoOverlay", nitProperty);
            }
        }
    }
    iTJSNativeInstance* CreateNativeInstance() override { return new VideoInstance(vm); }
};
