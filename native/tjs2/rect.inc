// RectItf's value type is also the result of Font.getGlyphDrawRect.
// The four edges live in the object, never in an enumerable TJS member.
struct RectEdges {
    tjs_int left = 0, top = 0, right = 0, bottom = 0;

    // Keep signed 32-bit coordinates even when two legal endpoints span
    // more than INT_MAX. Do all arithmetic wide before narrowing.
    static tjs_int narrow(tjs_int64 value) {
        const auto low = static_cast<tjs_uint32>(value);
        return low <= 0x7fffffffU ? static_cast<tjs_int>(low)
            : static_cast<tjs_int>(static_cast<tjs_int64>(low) - 0x100000000LL);
    }
    static tjs_int add(tjs_int a, tjs_int b) { return narrow(static_cast<tjs_int64>(a) + b); }
    tjs_int width() const { return narrow(static_cast<tjs_int64>(right) - left); }
    tjs_int height() const { return narrow(static_cast<tjs_int64>(bottom) - top); }
    bool empty() const { return right <= left || bottom <= top; }
    bool equal(const RectEdges& b) const {
        return left == b.left && top == b.top && right == b.right && bottom == b.bottom;
    }
    bool combine(const RectEdges& b, bool unite) {
        // Union uses endpoint extrema even if one input is inverted.
        const RectEdges next = unite
            ? RectEdges{std::min(left, b.left), std::min(top, b.top),
                        std::max(right, b.right), std::max(bottom, b.bottom)}
            : RectEdges{std::max(left, b.left), std::max(top, b.top),
                        std::min(right, b.right), std::min(bottom, b.bottom)};
        if(next.empty()) return false;
        *this = next;
        return true;
    }
};

class RectInstance final : public tTJSNativeInstance {
public:
    RectEdges edges;
    static tjs_int32 classId() {
        static const auto id = TJSRegisterNativeClass(u"Rect");
        return id;
    }
    static RectInstance* find(iTJSDispatch2* object) {
        if(!object || shuttingDown) return nullptr;
        const auto* custom = dynamic_cast<tTJSCustomObject*>(object);
        if(custom && !custom->IsLifetimeValid()) return nullptr;
        iTJSNativeInstance* instance = nullptr;
        if(TJS_FAILED(object->NativeInstanceSupport(TJS_NIS_GETINSTANCE, classId(), &instance)))
            return nullptr;
        return dynamic_cast<RectInstance*>(instance);
    }
    void set(tTJSVariant** args) {
        edges = {RectEdges::narrow(args[0]->AsInteger()), RectEdges::narrow(args[1]->AsInteger()),
                 RectEdges::narrow(args[2]->AsInteger()), RectEdges::narrow(args[3]->AsInteger())};
    }
    tjs_error Construct(tjs_int count, tTJSVariant** args, iTJSDispatch2*) override {
        if(count == 1) {
            // The source object is independent of its bound method receiver.
            const auto* source = find(args[0]->AsObjectClosureNoAddRef().Object);
            if(!source) return TJS_E_INVALIDPARAM;
            edges = source->edges;
        } else if(count == 4) {
            // The original constructor assigns each edge in argument order.
            // A super call on an existing derived object can see a partial
            // update on a conversion exception, unlike the set method.
            edges.left = RectEdges::narrow(args[0]->AsInteger());
            edges.top = RectEdges::narrow(args[1]->AsInteger());
            edges.right = RectEdges::narrow(args[2]->AsInteger());
            edges.bottom = RectEdges::narrow(args[3]->AsInteger());
        }
        return TJS_S_OK;
    }
};

class RectClass final : public tTJSNativeClass {
    enum class Op { Empty, Clear, Set, Size, Offset, Add, Point, Clip, Union, Intersects, Included, Equal };
    enum class Field { Left, Top, Right, Bottom, Width, Height, NativeArray };
    static tjs_error construct(tTJSVariant*, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) {
        auto* instance = RectInstance::find(receiver);
        return instance ? instance->Construct(count, args, receiver) : TJS_E_NATIVECLASSCRASH;
    }
    static tjs_error finalize(tTJSVariant*, tjs_int, tTJSVariant**, iTJSDispatch2*) { return TJS_S_OK; }

    template<Op op>
    static tjs_error method(tTJSVariant* result, tjs_int count, tTJSVariant** args, iTJSDispatch2* receiver) {
        auto* instance = RectInstance::find(receiver);
        if(!instance) return TJS_E_NATIVECLASSCRASH;
        auto& a = instance->edges;
        bool answer = false;
        if constexpr(op == Op::Empty) answer = a.empty();
        else if constexpr(op == Op::Clear) { a = {}; return TJS_S_OK; }
        else if constexpr(op == Op::Set) {
            if(count < 4) return TJS_E_BADPARAMCOUNT;
            instance->set(args);
            return TJS_S_OK;
        } else if constexpr(op == Op::Size || op == Op::Offset || op == Op::Add || op == Op::Point) {
            if(count < 2) return TJS_E_BADPARAMCOUNT;
            const auto x = RectEdges::narrow(args[0]->AsInteger()), y = RectEdges::narrow(args[1]->AsInteger());
            if constexpr(op == Op::Size) {
                a.right = RectEdges::add(a.left, x);
                a.bottom = RectEdges::add(a.top, y);
            } else if constexpr(op == Op::Offset) {
                a = {x, y, RectEdges::add(x, a.width()), RectEdges::add(y, a.height())};
            } else if constexpr(op == Op::Add) {
                a = {RectEdges::add(a.left, x), RectEdges::add(a.top, y),
                     RectEdges::add(a.right, x), RectEdges::add(a.bottom, y)};
            } else answer = a.left <= x && x < a.right && a.top <= y && y < a.bottom;
            if constexpr(op != Op::Point) return TJS_S_OK;
        } else {
            if(count < 1) return TJS_E_BADPARAMCOUNT;
            auto* object = args[0]->AsObjectClosureNoAddRef().Object;
            if(!object) return TJS_S_OK;
            const auto* source = RectInstance::find(object);
            if(!source) return TJS_E_INVALIDPARAM;
            const auto& b = source->edges;
            if constexpr(op == Op::Clip || op == Op::Union) answer = a.combine(b, op == Op::Union);
            else if constexpr(op == Op::Equal) answer = a.equal(b);
            else if constexpr(op == Op::Intersects)
                answer = !a.empty() && !b.empty() && a.left < b.right && a.top < b.bottom &&
                    a.right > b.left && a.bottom > b.top;
            else answer = !a.empty() && !b.empty() && b.left <= a.left && b.top <= a.top &&
                    b.right >= a.right && b.bottom >= a.bottom;
        }
        if(result) *result = static_cast<tjs_int>(answer);
        return TJS_S_OK;
    }

    template<Field field> static tjs_error get(tTJSVariant* result, iTJSDispatch2* receiver) {
        const auto* instance = RectInstance::find(receiver);
        if(!instance) return TJS_E_NATIVECLASSCRASH;
        const auto& a = instance->edges;
        if constexpr(field == Field::Left) *result = a.left;
        else if constexpr(field == Field::Top) *result = a.top;
        else if constexpr(field == Field::Right) *result = a.right;
        else if constexpr(field == Field::Bottom) *result = a.bottom;
        else if constexpr(field == Field::Width) *result = a.width();
        else if constexpr(field == Field::Height) *result = a.height();
        else TJS_eTJSError(u"Rect.nativeArray requires a native plugin pointer ABI");
        return TJS_S_OK;
    }
    template<Field field> static tjs_error put(const tTJSVariant* value, iTJSDispatch2* receiver) {
        if constexpr(field == Field::NativeArray) return TJS_E_ACCESSDENYED;
        auto* instance = RectInstance::find(receiver);
        if(!instance) return TJS_E_NATIVECLASSCRASH;
        auto& a = instance->edges;
        const auto v = RectEdges::narrow(value->AsInteger());
        if constexpr(field == Field::Left) a.left = v;
        else if constexpr(field == Field::Top) a.top = v;
        else if constexpr(field == Field::Right) a.right = v;
        else if constexpr(field == Field::Bottom) a.bottom = v;
        else if constexpr(field == Field::Width) a.right = RectEdges::add(a.left, v);
        else if constexpr(field == Field::Height) a.bottom = RectEdges::add(a.top, v);
        return TJS_S_OK;
    }
    template<Op op> void bind(const tjs_char* name) {
        RegisterNCM(name, TJSCreateNativeClassMethod(method<op>), u"Rect", nitMethod);
    }
    template<Field field> void property(const tjs_char* name) {
        RegisterNCM(name, TJSCreateNativeClassProperty(get<field>, put<field>), u"Rect", nitProperty);
    }
public:
    RectClass() : tTJSNativeClass(u"Rect") {
        SetClassID(RectInstance::classId());
        RegisterNCM(u"finalize", TJSCreateNativeClassMethod(finalize), u"Rect", nitMethod);
        RegisterNCM(u"Rect", TJSCreateNativeClassConstructor(construct), u"Rect", nitMethod);
        bind<Op::Empty>(u"isEmpty");
        bind<Op::Size>(u"setSize");
        bind<Op::Offset>(u"setOffset");
        bind<Op::Add>(u"addOffset");
        bind<Op::Clear>(u"clear");
        bind<Op::Set>(u"set");
        bind<Op::Clip>(u"clip");
        bind<Op::Union>(u"union");
        bind<Op::Intersects>(u"intersects");
        bind<Op::Included>(u"included");
        bind<Op::Point>(u"includedPos");
        bind<Op::Equal>(u"equal");
        property<Field::Width>(u"width");
        property<Field::Height>(u"height");
        property<Field::Left>(u"left");
        property<Field::Top>(u"top");
        property<Field::Right>(u"right");
        property<Field::Bottom>(u"bottom");
        property<Field::NativeArray>(u"nativeArray");
    }
    iTJSNativeInstance* CreateNativeInstance() override { return new RectInstance(); }
};
