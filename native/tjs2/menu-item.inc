// MenuItemIntf.cpp. Native references are independent of the public
// children Array (which a game may edit) and of current display order.
struct MenuBinding {
    Vm* vm;
    tjs_int32 classId;
};
class MenuInstance;
static MenuInstance* menuSlot(MenuBinding binding, iTJSDispatch2* receiver);

class MenuInstance final : public tTJSNativeInstance {
    MenuBinding binding;
    tjs_int64 id = 0;
    bool hasOwner = false, closing = false, retired = false, cacheValid = false;
    NativeStateValue action, cache;
    tTJSVariant clearMethod;
    std::map<tjs_int, NativeStateValue> children;

    static tjs_int indexOfSlot(const tTJSVariant& slot) {
        if(slot.Type() != tvtInteger || slot.AsInteger() < 0 || slot.AsInteger() >= 65536)
            TJS_eTJSError(u"Invalid registered menu slot");
        return static_cast<tjs_int>(slot);
    }
    void drop(tjs_int slot) {
        auto found = children.find(slot);
        if(found == children.end()) return;
        // A child's finalizer may edit the very same parent.
        tTJSVariant pending(found->second.value);
        children.erase(found);
        cacheValid = false;
    }
    tTJSVariant childAt(tjs_int slot) const {
        auto found = children.find(slot);
        return found == children.end() ? tTJSVariant() : found->second.value;
    }
public:
    explicit MenuInstance(MenuBinding binding)
        : binding(binding), action(binding.vm), cache(binding.vm) {}
    bool matches(MenuBinding type) const {
        return binding.vm == type.vm && binding.classId == type.classId;
    }
    bool live() const { return id && !retired; }
    tjs_error Construct(tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(id || closing || retired) return TJS_E_INVALIDOBJECT;
        // The Win32 constructor ignores the base's missing-argument status.
        // It still creates the menu, with Owner unset. An explicit null
        // action gives the menu its ordinary script owner.
        if(count) args[0]->AsObjectClosureNoAddRef();
        tTJSVariant nextAction;
        if(count) nextAction = *args[0];
        tTJSVariant target(receiver, receiver), caption(u""), attached(count != 0), response;
        if(count >= 2) {
            if(args[1]->Type() == tvtObject) caption = *args[1]; // host checks Window identity
            else caption = ttstr(*args[1]);
        }
        tTJSVariant* input[] = {&target, &caption, &attached};
        nativeBindingRequest(binding.vm, u"Menu.create", 3, input, &response);
        if(response.Type() != tvtInteger || response.AsInteger() < 1)
            TJS_eTJSError(u"Invalid MenuItem identity");
        id = response.AsInteger();
        hasOwner = count != 0;
        if(hasOwner) action.value = nextAction;
        return TJS_S_OK;
    }
    tTJSVariant call(const tjs_char* operation, std::initializer_list<tTJSVariant> values = {}) {
        if(!live()) TJS_eTJSError(u"MenuItem has been invalidated");
        if(values.size() > 4) TJS_eTJSError(u"Invalid menu argument count");
        tTJSVariant number(id), args[4], result;
        std::copy(values.begin(), values.end(), args);
        tTJSVariant* input[] = {&number, args, args + 1, args + 2, args + 3};
        nativeBindingRequest(binding.vm, operation, 1 + static_cast<int>(values.size()), input, &result);
        return result;
    }
    void Invalidate() override {
        if(!live() || closing || shuttingDown) return;
        krkr::ExecutionFrame delegation(2);
        closing = true;
        struct Guard { bool& value; ~Guard() { value = false; } } guard{closing};
        try {
            // The host cancels input and snapshots registration order only.
            // If a child removes a later child, skip the vacated slot. A
            // throwing finalizer leaves unvisited registrations for a retry.
            auto order = call(u"Menu.invalidate");
            for(const auto& key : bindingArray(order)) {
                const auto slot = indexOfSlot(key);
                auto child = childAt(slot);
                if(child.Type() == tvtObject) {
                    auto* owner = child.AsObjectNoAddRef();
                    // Like BaseMenuItem::Invalidate, release even a child
                    // invalidated earlier by the game. A thrown finalizer
                    // still interrupts this visit and leaves its slot live.
                    if(owner) owner->Invalidate(0, nullptr, nullptr, owner);
                    drop(slot);
                }
                call(u"Menu.releaseSlot", {key});
            }
            cache.value.Clear();
            clearMethod.Clear();
            action.value.Clear();
            const auto removed = call(u"Menu.finish");
            retired = true;
            // An ownerless command can disappear while its parent lives.
            // Drop only the null slot, so the next children read refreshes
            // the same Array even if the host reuses the slot immediately.
            if(!hasOwner && removed.Type() == tvtObject && removed.AsObjectNoAddRef()) {
                const auto& fields = bindingArray(removed);
                if(fields.size() == 2 && fields[0].Type() == tvtObject) {
                    auto* parent = menuSlot(binding, fields[0].AsObjectNoAddRef());
                    if(parent) parent->drop(indexOfSlot(fields[1]));
                }
            }
        } catch(...) {
            try { call(u"Menu.abort"); } catch(...) {}
            throw;
        }
    }
    void change(const tTJSVariant& value, const tTJSVariant* index, bool remove) {
        auto* object = value.Type() == tvtObject ? value.AsObjectNoAddRef() : nullptr;
        auto* child = menuSlot(binding, object);
        if(!child) TJS_eTJSError(krkr::formatTvpMessage(u"TVPSpecifyMenuItem", nullptr, 0));
        // CastFromVariant precedes the integer conversion, even for a child
        // whose underlying platform menu has already gone away.
        tTJSVariant position;
        if(index) position = static_cast<tjs_int>(*index);
        if(!child->live()) return;
        tTJSVariant owner(object, object);
        if(remove) {
            const auto released = call(u"Menu.remove", {child->id});
            if(released.Type() == tvtInteger) drop(indexOfSlot(released));
            return;
        }
        const auto moved = call(u"Menu.insert", {child->id, position});
        if(moved.Type() == tvtObject && !moved.AsObjectNoAddRef()) return;
        const auto& fields = bindingArray(moved);
        if(fields.size() != 3) TJS_eTJSError(u"Invalid menu registration");
        // Add the new ownership edge before dropping the previous one.
        // Store the actual item, never a borrowed closure's unrelated this.
        const auto slot = indexOfSlot(fields[0]);
        const auto inserted = children.try_emplace(slot, binding.vm);
        if(!inserted.second) TJS_eTJSError(u"Menu registration slot is already occupied");
        // BaseMenuItem::AddChild retains Owner only when Construct set it.
        // new MenuItem() has a display entry but no script ownership edge.
        inserted.first->second.value = child->hasOwner ? owner
            : tTJSVariant(static_cast<iTJSDispatch2*>(nullptr));
        cacheValid = false;
        if(fields[1].Type() == tvtObject) {
            auto* previous = menuSlot(binding, fields[1].AsObjectNoAddRef());
            if(previous) previous->drop(indexOfSlot(fields[2]));
        }
    }
    tjs_error readChildren(tTJSVariant* result) {
        if(cache.value.Type() == tvtVoid) {
            // Resolve Array.clear through the actual factory once. A game
            // can replace the public Array name and the cache's clear field.
            iTJSDispatch2* type = nullptr;
            krkr::NativeOwner<iTJSDispatch2> array(TJSCreateArrayObject(&type));
            krkr::NativeOwner<iTJSDispatch2> factory(type);
            const auto status = type->PropGet(0, u"clear", nullptr, &clearMethod, type);
            if(TJS_FAILED(status)) return status;
            if(clearMethod.Type() != tvtObject || !clearMethod.AsObjectNoAddRef()) return TJS_E_INVALIDTYPE;
            cache.value = tTJSVariant(array.get(), array.get());
        }
        tTJSVariant snapshot(cache.value);
        if(!cacheValid) {
            auto* array = snapshot.AsObjectNoAddRef();
            if(array->IsValid(0, nullptr, nullptr, array) != TJS_S_TRUE) {
                *result = snapshot;
                return TJS_S_OK;
            }
            tTJSVariant clear(clearMethod);
            const auto cleared = clear.AsObjectNoAddRef()->FuncCall(0, nullptr, nullptr, nullptr, 0, nullptr, array);
            if(!live()) return TJS_E_INVALIDOBJECT;
            // An explicitly invalidated cache remains the same invalid
            // Array. Rebuilding it must not create a replacement.
            if(array->IsValid(0, nullptr, nullptr, array) == TJS_S_TRUE) {
                if(TJS_FAILED(cleared)) return cleared;
                const auto order = call(u"Menu.order");
                tjs_int next = 0;
                for(const auto& key : bindingArray(order)) {
                    if(!(next % 256)) krkr_vm_check_cancellation();
                    auto value = childAt(indexOfSlot(key));
                    if(value.Type() != tvtObject) continue;
                    auto* child = menuSlot(binding, value.AsObjectNoAddRef());
                    if(!child || !child->hasOwner) value = tTJSVariant(static_cast<iTJSDispatch2*>(nullptr));
                    const auto status = array->PropSetByNum(TJS_MEMBERENSURE, next++, &value, array);
                    if(TJS_FAILED(status)) return status;
                }
            }
            cacheValid = true;
        }
        *result = snapshot;
        return TJS_S_OK;
    }
    tjs_error onClick(iTJSDispatch2* receiver, tTJSVariant* result) {
        return invokeActionEvent(action.value, receiver, u"onClick", ttstr(u"action"), result);
    }
    void popup(tTJSVariant** args, tTJSVariant* result) {
        const auto flags = static_cast<tjs_int64>(static_cast<tjs_uint32>(args[0]->AsInteger()));
        const auto x = static_cast<tjs_int>(*args[1]), y = static_cast<tjs_int>(*args[2]);
        krkr::NativeOwner<iTJSDispatch2> token(TJSCreateArrayObject());
        tTJSVariant request(token.get(), token.get());
        try {
            const auto selected = call(u"Menu.popup", {flags, x, y, request});
            if(result) *result = selected;
        } catch(...) {
            // Use the original request identity even if the receiver was
            // invalidated while the modal loop was suspended.
            tTJSVariant* input[] = {&request};
            try { nativeBindingRequest(binding.vm, u"Menu.modalAbort", 1, input); } catch(...) {}
            throw;
        }
    }
};

static MenuInstance* menuSlot(MenuBinding binding, iTJSDispatch2* receiver) {
    if(!receiver) return nullptr;
    iTJSNativeInstance* native = nullptr;
    if(TJS_FAILED(receiver->NativeInstanceSupport(TJS_NIS_GETINSTANCE, binding.classId, &native))) return nullptr;
    auto* item = dynamic_cast<MenuInstance*>(native);
    return item && item->matches(binding) ? item : nullptr;
}

static tjs_error menuReceiver(MenuBinding binding, iTJSDispatch2* receiver, MenuInstance*& item,
                              bool constructor = false) {
    if(shuttingDown) return TJS_E_INVALIDOBJECT;
    const auto* object = dynamic_cast<tTJSCustomObject*>(receiver);
    if(object && !object->IsLifetimeValid()) return TJS_E_INVALIDOBJECT;
    item = menuSlot(binding, receiver);
    if(!item) return TJS_E_NATIVECLASSCRASH;
    return constructor || item->live() ? TJS_S_OK : TJS_E_INVALIDOBJECT;
}

class MenuConstructor final : public tTJSNativeClassConstructor {
    MenuBinding binding;
public:
    explicit MenuConstructor(MenuBinding binding) : tTJSNativeClassConstructor(nullptr), binding(binding) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassConstructor::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        MenuInstance* item = nullptr;
        const auto status = menuReceiver(binding, receiver, item, true);
        if(TJS_FAILED(status)) return status;
        return item->Construct(count, args, receiver);
    }
};

enum class MenuOperation { Add, Insert, Remove, Popup, Click };
class MenuMethod final : public tTJSNativeClassMethod {
    MenuBinding binding;
    MenuOperation method;
public:
    MenuMethod(MenuBinding binding, MenuOperation method)
        : tTJSNativeClassMethod(nullptr), binding(binding), method(method) {}
    tjs_error FuncCall(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassMethod::FuncCall(flag, member, hint, result, count, args, receiver);
        if(result) result->Clear();
        krkr::ExecutionFrame delegation(2);
        MenuInstance* item = nullptr;
        const auto status = menuReceiver(binding, receiver, item);
        if(TJS_FAILED(status)) return status;
        if(method == MenuOperation::Click) return item->onClick(receiver, result);
        if(method == MenuOperation::Popup) {
            if(count < 3) return TJS_E_BADPARAMCOUNT;
            item->popup(args, result);
        } else {
            if(count < (method == MenuOperation::Insert ? 2 : 1)) return TJS_E_BADPARAMCOUNT;
            item->change(*args[0], method == MenuOperation::Insert ? args[1] : nullptr,
                         method == MenuOperation::Remove);
        }
        return TJS_S_OK;
    }
};

enum class MenuField { Text, Boolean, Group, Index, Relation, Children, View };
class MenuProperty final : public tTJSNativeClassProperty {
    MenuBinding binding;
    const tjs_char* key;
    MenuField field;
public:
    MenuProperty(MenuBinding binding, const tjs_char* key, MenuField field)
        : tTJSNativeClassProperty(nullptr, nullptr), binding(binding), key(key), field(field) {}
    tjs_error PropGet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        tTJSVariant* result, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropGet(flag, member, hint, result, receiver);
        if(!result) return TJS_E_FAIL;
        MenuInstance* item = nullptr;
        const auto status = menuReceiver(binding, receiver, item);
        if(TJS_FAILED(status)) return status;
        switch(field) {
            case MenuField::Index: *result = item->call(u"Menu.index"); break;
            case MenuField::Relation: *result = item->call(u"Menu.relation", {key}); break;
            case MenuField::Children: return item->readChildren(result);
            case MenuField::View: *result = item->call(u"Menu.view"); break;
            default: *result = item->call(u"Menu.get", {key}); break;
        }
        return TJS_S_OK;
    }
    tjs_error PropSet(tjs_uint32 flag, const tjs_char* member, tjs_uint32* hint,
        const tTJSVariant* input, iTJSDispatch2* receiver) override {
        if(member) return tTJSNativeClassProperty::PropSet(flag, member, hint, input, receiver);
        if(!input) return TJS_E_FAIL;
        if(field == MenuField::Relation || field == MenuField::Children || field == MenuField::View)
            return TJS_E_ACCESSDENYED;
        MenuInstance* item = nullptr;
        const auto status = menuReceiver(binding, receiver, item);
        if(TJS_FAILED(status)) return status;
        if(field == MenuField::Index) item->call(u"Menu.index", {static_cast<tjs_int>(*input)});
        else {
            tTJSVariant converted;
            if(field == MenuField::Text) converted = ttstr(*input);
            else if(field == MenuField::Group) converted = static_cast<tjs_int>(*input) & 255;
            else converted = static_cast<tjs_int>(input->operator bool());
            item->call(u"Menu.set", {key, converted});
        }
        return TJS_S_OK;
    }
};

class MenuItemClass final : public tTJSNativeClass {
    MenuBinding binding;
    static tjs_error noOp(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }
public:
    explicit MenuItemClass(Vm* vm) : tTJSNativeClass(u"MenuItem"),
        binding{vm, TJSRegisterNativeClass(u"MenuItem")} {
        SetClassID(binding.classId);
        RegisterNCM(u"MenuItem", new MenuConstructor(binding), u"MenuItem", nitMethod);
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(noOp), u"MenuItem", nitMethod);
        const auto method = [this](const tjs_char* name, MenuOperation action) {
            RegisterNCM(name, new MenuMethod(binding, action), u"MenuItem", nitMethod);
        };
        const auto property = [this](const tjs_char* name, MenuField field) {
            RegisterNCM(name, new MenuProperty(binding, name, field), u"MenuItem", nitProperty);
        };
        method(u"add", MenuOperation::Add);
        method(u"insert", MenuOperation::Insert);
        method(u"remove", MenuOperation::Remove);
        method(u"popup", MenuOperation::Popup);
        method(u"onClick", MenuOperation::Click);
        for(const auto* text : {u"caption", u"shortcut"}) property(text, MenuField::Text);
        for(const auto* bit : {u"checked", u"enabled", u"radio", u"visible"}) property(bit, MenuField::Boolean);
        for(const auto* relation : {u"parent", u"window", u"root"}) property(relation, MenuField::Relation);
        property(u"group", MenuField::Group);
        property(u"index", MenuField::Index);
        property(u"children", MenuField::Children);
        property(u"__menuId", MenuField::View);
    }
    iTJSNativeInstance* CreateNativeInstance() override { return new MenuInstance(binding); }
};
