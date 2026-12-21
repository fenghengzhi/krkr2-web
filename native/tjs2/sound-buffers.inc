// WaveIntf, MIDIIntf and CDDAIntf have separate native types. All calls
// authenticate their actual receiver before checking or converting arguments.
// A JS sound registration is weak. Closures and mutable collections stay here.
enum class BufferKind { Wave, Midi, Cdda };
struct SoundType {
    BufferKind kind;
    const tjs_char* name;
    const tjs_char* key;
};
constexpr SoundType soundTypes[] = {
    {BufferKind::Wave, u"WaveSoundBuffer", u"wave"},
    {BufferKind::Midi, u"MIDISoundBuffer", u"midi"},
    {BufferKind::Cdda, u"CDDASoundBuffer", u"cdda"},
};
struct SoundBinding {
    Vm* vm;
    tjs_int32 classId;
    BufferKind kind;
};

// Only access arrays made by the bridge for the current host reply. Do not
// invoke a script-defined count/index property while walking a private packet.
static std::deque<tTJSVariant>& soundList(const tTJSVariant& value) {
    auto* object = value.Type() == tvtObject ? dynamic_cast<tTJSArrayObject*>(value.AsObjectNoAddRef()) : nullptr;
    iTJSNativeInstance* instance = nullptr;
    if(!object || TJS_FAILED(object->NativeInstanceSupport(TJS_NIS_GETINSTANCE, TJSGetArrayClassID(), &instance)))
        TJS_eTJSError(u"Expected an internal sound array");
    auto* array = dynamic_cast<tTJSArrayNI*>(instance);
    if(!array) TJS_eTJSError(u"Missing sound array instance");
    return array->Items;
}

static void initializeSoundOptions(SoundBinding binding) {
    if(binding.kind == BufferKind::Cdda) {
        nativeBindingRequest(binding.vm, u"Sound.initCdda", 0, nullptr);
    } else if(binding.kind == BufferKind::Wave) {
        tTJSVariant packet;
        nativeBindingRequest(binding.vm, u"Sound.waveOptions", 0, nullptr, &packet);
        if(packet.Type() == tvtVoid) return;
        auto& options = soundList(packet);
        if(options.size() != 7) TJS_eTJSError(u"Invalid Wave sound options");
        // These three command-line switches use TJS's own integer parser.
        for(int i : {1, 5, 6}) if(options[i].Type() != tvtVoid) options[i] = options[i].AsInteger();
        tTJSVariant* args[7];
        for(int i = 0; i < 7; ++i) args[i] = &options[i];
        nativeBindingRequest(binding.vm, u"Sound.initWave", 7, args);
    }
}

// An action, label dictionary or filter entry may point back to its owner.
// Give terminal VM disposal a way to break each of these private edges.
class SoundValue {
    Vm* vm;
public:
    tTJSVariant value;
    explicit SoundValue(Vm* vm) : vm(vm) { vm->nativeStates.insert(&value); }
    ~SoundValue() { vm->nativeStates.erase(&value); }
    SoundValue(const SoundValue&) = delete;
    SoundValue& operator=(const SoundValue&) = delete;
};

class SoundBufferInstance final : public tTJSNativeInstance {
    SoundBinding binding;
    const tjs_char* kind;
    tjs_int64 id = 0;
    SoundValue action, filters, labels;
    tTJSVariant flags;
    bool closing = false, retired = false;
    void clearLabels() {
        if(labels.value.Type() != tvtObject) return;
        tTJSVariant old(labels.value);
        labels.value.Clear();
        auto* object = old.AsObjectNoAddRef();
        if(object) object->Invalidate(0, nullptr, nullptr, object);
    }
    void deliver(iTJSDispatch2* receiver, const tTJSVariant& notification) {
        auto& row = soundList(notification);
        if(row.empty() || row.size() > 2 || row[0].Type() != tvtString)
            TJS_eTJSError(u"Invalid sound notification");
        tTJSVariant disabled;
        nativeBindingRequest(binding.vm, u"System.eventDisabled", 0, nullptr, &disabled);
        if(disabled.operator bool() || retired) return;
        krkr::ExecutionFrame delegation(2);
        ttstr member(row[0]);
        tTJSVariant* argument = row.size() == 2 ? &row[1] : nullptr;
        const auto status = receiver->FuncCall(0, member.c_str(), nullptr, nullptr,
            argument ? 1 : 0, argument ? &argument : nullptr, receiver);
        if(TJS_FAILED(status)) TJSThrowFrom_tjs_error(status, member.c_str());
    }
    void releaseSelection(iTJSDispatch2* receiver, const tjs_char* method, const tTJSVariant& ticket) {
        if(retired) return;
        // A secondary cleanup failure must never replace the original Open
        // exception. Retirement also drops all remaining selection tickets.
        try { command(receiver, method, {ticket}); } catch(...) {}
    }
public:
    bool useVisBuffer = false;
    SoundBufferInstance(SoundBinding binding, const tjs_char* kind)
        : binding(binding), kind(kind), action(binding.vm), filters(binding.vm), labels(binding.vm) {
        krkr::NativeOwner<iTJSDispatch2> array(TJSCreateArrayObject());
        filters.value = tTJSVariant(array.get(), array.get());
    }
    bool matches(SoundBinding expected) const {
        return binding.vm == expected.vm && binding.classId == expected.classId && !retired && !closing;
    }
    tjs_int64 identifier() const { return id; }
    tjs_error Construct(tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(count < 1) return TJS_E_BADPARAMCOUNT;
        args[0]->AsObjectClosureNoAddRef();
        tTJSVariant owner(*args[0]);
        if(!id) {
            tTJSVariant name(kind), target(receiver, receiver), result;
            tTJSVariant* input[] = {&name, &target};
            nativeBindingRequest(binding.vm, u"Sound.create", 2, input, &result);
            if(retired) return TJS_E_INVALIDOBJECT;
            if(result.Type() != tvtInteger || result.AsInteger() <= 0) TJS_eTJSError(u"Invalid sound identity");
            id = result.AsInteger();
        }
        action.value = owner;
        return TJS_S_OK;
    }
    void Invalidate() override {
        if(closing || retired || shuttingDown) return;
        closing = true;
        struct Scope { bool& flag; ~Scope() { flag = false; } } scope{closing};
        if(id) {
            tTJSVariant number(id);
            tTJSVariant* args[] = {&number};
            nativeBindingRequest(binding.vm, u"Sound.retire", 1, args);
            id = 0;
        }
        clearLabels();
        filters.value.Clear();
        flags.Clear();
        action.value.Clear();
        retired = true;
    }
    tjs_error notify(iTJSDispatch2* receiver, const tjs_char* event, const tjs_char* field,
                     tTJSVariant* argument, tTJSVariant* result) {
        return invokeActionEvent(action.value, receiver, event, ttstr(u"action"), result, field, argument);
    }
    tTJSVariant command(iTJSDispatch2* receiver, const tjs_char* name,
                        std::initializer_list<tTJSVariant> values = {}, tTJSVariant* snapshot = nullptr) {
        if(!id || retired || closing) TJS_eTJSError(u"SoundBuffer has been invalidated");
        if(values.size() > 3) TJS_eTJSError(u"Invalid sound argument count");
        tTJSVariant number(id), method(name), empty, input[3], response;
        tTJSVariant* args[] = {&number, &method, snapshot ? snapshot : &empty, &input[0], &input[1], &input[2]};
        std::copy(values.begin(), values.end(), input);
        nativeBindingRequest(binding.vm, u"Sound.call", 3 + static_cast<int>(values.size()), args, &response);
        auto& packet = soundList(response);
        if(packet.empty()) TJS_eTJSError(u"Missing sound result");
        // Stop, replacement fades and Open may synchronously reenter this
        // buffer. Keep the original response independent of any nested call.
        for(std::size_t i = 1; !retired && i < packet.size(); ++i) deliver(receiver, packet[i]);
        return packet.front();
    }
    tTJSVariant getCollection(iTJSDispatch2* receiver, const tjs_char* name) {
        if(!TJS_strcmp(name, u"filters")) return filters.value;
        tTJSVariant number(id), target(receiver, receiver);
        if(!TJS_strcmp(name, u"flags")) {
            if(flags.Type() == tvtVoid) {
                tTJSVariant* args[] = {&number, &target};
                nativeBindingRequest(binding.vm, u"Sound.flags", 2, args, &flags);
            }
            return flags;
        }
        if(labels.value.Type() == tvtVoid) {
            tTJSVariant dictionary = command(receiver, u"get", {u"labels"});
            tTJSVariant* args[] = {&number, &target, &dictionary};
            nativeBindingRequest(binding.vm, u"Sound.bindLabels", 3, args);
            if(!retired) labels.value = dictionary;
        }
        return labels.value;
    }
    tjs_error readVisualization(iTJSDispatch2* receiver, tTJSVariant* result,
                                tjs_int count, tTJSVariant** args) {
        if(count < 3) return TJS_E_BADPARAMCOUNT;
        // Win32 accepts a plugin's process address. Never interpret an
        // integer supplied by a game as a pointer into the WebAssembly VM.
        // A TJS Array is the Web destination, with interleaved signed samples.
        tTJSVariant destination(*args[0]);
        auto* target = destination.Type() == tvtObject
            ? dynamic_cast<tTJSArrayObject*>(destination.AsObjectNoAddRef()) : nullptr;
        if(!target) destination.AsInteger();
        const auto ahead = count > 3 ? static_cast<tjs_int>(args[3]->AsInteger()) : 0;
        const auto frames = static_cast<tjs_int>(args[1]->AsInteger());
        const auto channels = static_cast<tjs_int>(args[2]->AsInteger());
        if(result) *result = static_cast<tjs_int>(0);
        if(!useVisBuffer || !target || frames <= 0 || channels < 1 || channels > 8 || ahead < 0)
            return TJS_S_OK;
        auto value = command(receiver, u"getVisBuffer", {frames, channels, ahead});
        if(value.Type() == tvtVoid) return TJS_S_OK;
        auto* bytes = value.AsOctetNoAddRef();
        if(!bytes || !bytes->GetLength()) return TJS_S_OK;
        const auto size = bytes->GetLength();
        const auto stride = static_cast<unsigned>(2 * channels);
        if(size > 32768 || size % stride || size / stride > static_cast<unsigned>(frames))
            TJS_eTJSError(u"Invalid Wave visualization packet");
        const auto* data = bytes->GetData();
        for(unsigned at = 0; at < size; at += 2) {
            if(!(at % 2048)) krkr_vm_check_cancellation();
            const int bits = data[at] | (data[at + 1] << 8);
            tTJSVariant sample(static_cast<tjs_int>(bits >= 32768 ? bits - 65536 : bits));
            const auto status = target->PropSetByNum(TJS_MEMBERENSURE | TJS_IGNOREPROP, at / 2, &sample, target);
            if(TJS_FAILED(status)) return status;
        }
        if(result) *result = static_cast<tjs_int>(size / stride);
        return TJS_S_OK;
    }
    tjs_error open(iTJSDispatch2* receiver, const tTJSVariant& input) {
        // Convert storage before replacing any playing media. MIDI opens
        // the new stream before Stop, CDDA selects a disc before Close.
        tTJSVariant storage{ttstr(input)};
        if(binding.kind == BufferKind::Midi) {
            const auto ticket = command(receiver, u"prepareMidi", {storage});
            try { command(receiver, u"stop"); }
            catch(...) { releaseSelection(receiver, u"releaseMidi", ticket); throw; }
            try {
                clearLabels();
                command(receiver, u"openMidi", {ticket});
            } catch(...) {
                releaseSelection(receiver, u"releaseMidi", ticket);
                if(!retired) {
                    try { command(receiver, u"midiFailure"); } catch(...) {}
                }
                throw;
            }
            return TJS_S_OK;
        }
        if(binding.kind == BufferKind::Cdda) {
            const auto ticket = command(receiver, u"prepareCdda", {storage});
            // A void ticket is the Web player's direct audio file path.
            if(ticket.Type() != tvtVoid) {
                if(ticket.AsInteger() == -1) {
                    command(receiver, u"unload");
                    command(receiver, u"invalidCddaDrive");
                    return TJS_S_OK;
                }
                try {
                    command(receiver, u"stopCdda", {ticket});
                    clearLabels();
                    command(receiver, u"unloadCdda", {ticket});
                    clearLabels();
                    command(receiver, u"openCdda", {ticket});
                } catch(...) { releaseSelection(receiver, u"releaseCdda", ticket); throw; }
                return TJS_S_OK;
            }
        }
        if(binding.kind == BufferKind::Wave) command(receiver, u"stop");
        clearLabels();
        command(receiver, u"unload");
        // A reentrant status action may have requested labels at Unload.
        clearLabels();
        if(binding.kind == BufferKind::Wave) {
            tTJSVariant array(filters.value), snapshot;
            tTJSVariant* inputArray[] = {&array};
            krkr::NativeOwner<PhaseVocoderSnapshot> read(new PhaseVocoderSnapshot(binding.vm));
            const auto status = read->FuncCall(0, nullptr, nullptr, &snapshot, 1, inputArray, receiver);
            if(TJS_FAILED(status)) return status;
            command(receiver, u"open", {storage}, &snapshot);
        } else command(receiver, u"open", {storage});
        return TJS_S_OK;
    }
};

static tjs_error soundInstance(SoundBinding binding, iTJSDispatch2* receiver, SoundBufferInstance*& sound) {
    if(!receiver) return TJS_E_NATIVECLASSCRASH;
    if(shuttingDown) return TJS_E_INVALIDOBJECT;
    const auto* object = dynamic_cast<tTJSCustomObject*>(receiver);
    if(object && !object->IsLifetimeValid()) return TJS_E_INVALIDOBJECT;
    iTJSNativeInstance* instance = nullptr;
    if(TJS_FAILED(receiver->NativeInstanceSupport(TJS_NIS_GETINSTANCE, binding.classId, &instance)))
        return TJS_E_NATIVECLASSCRASH;
    sound = dynamic_cast<SoundBufferInstance*>(instance);
    return sound && sound->matches(binding) ? TJS_S_OK : TJS_E_NATIVECLASSCRASH;
}

class SoundConstructor final : public tTJSNativeClassConstructor {
    SoundBinding binding;
public:
    explicit SoundConstructor(SoundBinding binding) : tTJSNativeClassConstructor(nullptr), binding(binding) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassConstructor::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        SoundBufferInstance* sound = nullptr;
        const auto status = soundInstance(binding, receiver, sound);
        if(TJS_FAILED(status)) return status;
        return sound->Construct(count, args, receiver);
    }
};

static void freeWaveDevice(SoundBinding binding) {
    // Stop on every live Wave receiver, bypassing script overrides of stop().
    // A synchronous status action can invalidate any owner or restart itself.
    tTJSVariant after(0), find(u"waveAfter"), release(u"releaseWaveBuffer");
    while(true) {
        tTJSVariant next;
        tTJSVariant* request[] = {&find, &after};
        nativeBindingRequest(binding.vm, u"Sound.global", 2, request, &next);
        if(next.Type() == tvtVoid) return;
        auto& row = soundList(next);
        if(row.size() != 2 || row[0].AsInteger() <= after.AsInteger())
            TJS_eTJSError(u"Invalid Wave release order");
        after = row[0];
        auto* owner = row[1].AsObjectNoAddRef();
        SoundBufferInstance* sound = nullptr;
        if(TJS_FAILED(soundInstance(binding, owner, sound)) || sound->identifier() != after.AsInteger()) continue;
        sound->command(owner, u"stop");
        if(!sound->matches(binding)) continue;
        sound->useVisBuffer = false;
        tTJSVariant* command[] = {&release, &after};
        nativeBindingRequest(binding.vm, u"Sound.global", 2, command);
    }
}

enum class SoundOperation { Open, Play, Stop, Fade, StopFade, SetPos, Status, FadeCompleted, Label, Visualize, Free };
class SoundMethod final : public tTJSNativeClassMethod {
    SoundBinding binding;
    SoundOperation method;
public:
    SoundMethod(SoundBinding binding, SoundOperation method)
        : tTJSNativeClassMethod(nullptr), binding(binding), method(method) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        krkr::ExecutionFrame delegation(2);
        if(method == SoundOperation::Free) { freeWaveDevice(binding); return TJS_S_OK; }
        SoundBufferInstance* sound = nullptr;
        const auto status = soundInstance(binding, receiver, sound);
        if(TJS_FAILED(status)) return status;
        switch(method) {
            case SoundOperation::Open:
                if(count < 1) return TJS_E_BADPARAMCOUNT;
                return sound->open(receiver, *args[0]);
            case SoundOperation::Play: sound->command(receiver, u"play"); break;
            case SoundOperation::Stop: sound->command(receiver, u"stop"); break;
            case SoundOperation::Fade: {
                if(count < 2) return TJS_E_BADPARAMCOUNT;
                const tjs_int target = static_cast<tjs_int>(args[0]->AsInteger());
                const tjs_int time = static_cast<tjs_int>(args[1]->AsInteger());
                const tjs_int delay = count > 2 && args[2]->Type() != tvtVoid
                    ? static_cast<tjs_int>(args[2]->AsInteger()) : 0;
                // Validate before replacing an active fade. Its completion
                // can itself execute more script before the new fade starts.
                sound->command(receiver, u"prepareFade", {target, time, delay});
                sound->command(receiver, u"stopFade", {false});
                sound->command(receiver, u"fade", {target, time, delay});
                break;
            }
            case SoundOperation::StopFade: sound->command(receiver, u"stopFade", {true}); break;
            case SoundOperation::SetPos:
                if(count < 3) return TJS_E_BADPARAMCOUNT;
                sound->command(receiver, u"setPos", {args[0]->AsReal(), args[1]->AsReal(), args[2]->AsReal()});
                break;
            case SoundOperation::Status:
                return sound->notify(receiver, u"onStatusChanged", u"status", count ? args[0] : nullptr, result);
            case SoundOperation::FadeCompleted:
                return sound->notify(receiver, u"onFadeCompleted", nullptr, nullptr, result);
            case SoundOperation::Label:
                return sound->notify(receiver, u"onLabel", u"name", count ? args[0] : nullptr, result);
            case SoundOperation::Visualize:
                return sound->readVisualization(receiver, result, count, args);
            case SoundOperation::Free: break;
        }
        return TJS_S_OK;
    }
};

enum class SoundField { Integer, Real, Boolean, ReadOnly, Duration, Collection, VisBuffer, Global };
class SoundProperty final : public tTJSNativeClassProperty {
    SoundBinding binding;
    const tjs_char* key;
    SoundField field;
    tjs_error dispatch(iTJSDispatch2* receiver, tTJSVariant* result, const tTJSVariant* input) {
        if(shuttingDown) return TJS_E_INVALIDOBJECT;
        if(field == SoundField::Global) {
            tTJSVariant name(key), value;
            if(input) value = static_cast<tjs_int>(*input);
            tTJSVariant* args[] = {&name, &value};
            nativeBindingRequest(binding.vm, u"Sound.global", input ? 2 : 1, args, result);
            return TJS_S_OK;
        }
        if(input && (field == SoundField::ReadOnly || field == SoundField::Collection)) return TJS_E_ACCESSDENYED;
        SoundBufferInstance* sound = nullptr;
        const auto status = soundInstance(binding, receiver, sound);
        if(TJS_FAILED(status)) return status;
        if(field == SoundField::VisBuffer) {
            if(input) sound->useVisBuffer = static_cast<tjs_int>(*input) != 0;
            else *result = static_cast<tjs_int>(sound->useVisBuffer);
            return TJS_S_OK;
        }
        if(input) {
            // The native totalTime setter checks the receiver but does not
            // convert its input or change playback.
            if(field == SoundField::Duration) return TJS_S_OK;
            tTJSVariant converted;
            if(field == SoundField::Boolean) converted = static_cast<tjs_int>(input->operator bool());
            else if(field == SoundField::Real) converted = input->AsReal();
            else converted = input->AsInteger();
            sound->command(receiver, u"set", {key, converted});
        } else if(field == SoundField::Collection) {
            *result = sound->getCollection(receiver, key);
        } else {
            *result = sound->command(receiver, u"get", {key});
        }
        return TJS_S_OK;
    }
public:
    SoundProperty(SoundBinding binding, const tjs_char* key, SoundField field)
        : tTJSNativeClassProperty(nullptr, nullptr), binding(binding), key(key), field(field) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, receiver);
        if(!result) return TJS_E_FAIL;
        return dispatch(receiver, result, nullptr);
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, receiver);
        if(!input) return TJS_E_FAIL;
        return dispatch(receiver, nullptr, input);
    }
};

class SoundBufferClass final : public tTJSNativeClass {
    SoundBinding binding;
    const tjs_char* key;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    SoundBufferClass(Vm* vm, const SoundType& type) : tTJSNativeClass(type.name),
        binding{vm, TJSRegisterNativeClass(type.name), type.kind}, key(type.key) {
        const auto* name = type.name;
        SetClassID(binding.classId);
        RegisterNCM(name, new SoundConstructor(binding), name, nitMethod);
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(noOp), name, nitMethod);
        const auto method = [this, name](const tjs_char* member, SoundOperation operation) {
            RegisterNCM(member, new SoundMethod(binding, operation), name, nitMethod);
        };
        const auto property = [this, name](const tjs_char* member, SoundField field) {
            RegisterNCM(member, new SoundProperty(binding, member, field), name, nitProperty);
        };
        method(u"open", SoundOperation::Open);
        method(u"play", SoundOperation::Play);
        method(u"stop", SoundOperation::Stop);
        method(u"fade", SoundOperation::Fade);
        method(u"stopFade", SoundOperation::StopFade);
        method(u"onStatusChanged", SoundOperation::Status);
        method(u"onFadeCompleted", SoundOperation::FadeCompleted);
        method(u"onLabel", SoundOperation::Label);
        // Keep Web's existing position, format and transport extensions
        // for MIDI scores and imported audio tracks.
        for(const auto* item : {u"position", u"samplePosition", u"volume", u"volume2", u"pan", u"frequency"})
            property(item, SoundField::Integer);
        property(u"looping", SoundField::Boolean);
        property(u"paused", type.kind == BufferKind::Wave ? SoundField::Boolean : SoundField::Integer);
        property(u"totalTime", SoundField::Duration);
        for(const auto* item : {u"status", u"bits", u"channels"}) property(item, SoundField::ReadOnly);
        for(const auto* item : {u"labels", u"flags", u"filters"}) property(item, SoundField::Collection);
        if(type.kind == BufferKind::Wave) {
            method(u"freeDirectSound", SoundOperation::Free);
            method(u"getVisBuffer", SoundOperation::Visualize);
            property(u"useVisBuffer", SoundField::VisBuffer);
            method(u"setPos", SoundOperation::SetPos);
            for(const auto* item : {u"posX", u"posY", u"posZ"}) property(item, SoundField::Real);
            RegisterNCM(u"globalVolume", new SoundProperty(binding, u"volume", SoundField::Global),
                name, nitProperty, TJS_STATICMEMBER);
            RegisterNCM(u"globalFocusMode", new SoundProperty(binding, u"focusMode", SoundField::Global),
                name, nitProperty, TJS_STATICMEMBER);
            RegisterNCM(u"PhaseVocoder", new PhaseVocoderClass(vm), name, nitClass, TJS_STATICMEMBER);
            RegisterNCM(u"__snapshotPhaseVocoderFilters", new PhaseVocoderSnapshot(vm), name, nitMethod, TJS_STATICMEMBER);
        } else if(type.kind == BufferKind::Midi) {
            RegisterNCM(u"midiOut", new MidiOutMethod(vm), name, nitMethod);
        }
    }
    iTJSNativeInstance* CreateNativeInstance() override {
        // The fixed native constructors initialize their options before
        // Construct gets a chance to reject missing or invalid action owners.
        initializeSoundOptions(binding);
        return new SoundBufferInstance(binding, key);
    }
};
