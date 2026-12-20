//---------------------------------------------------------------------------
/*
        TJS2 Script Engine
        Copyright (C) 2000 W.Dee <dee@kikyou.info> and contributors

        See details of license at "license.txt"
*/
//---------------------------------------------------------------------------
// Intermediate Code Execution
//---------------------------------------------------------------------------
#pragma once
#include <cstdint>
#include <memory>
#include <mutex>

namespace TJS {

    extern void TJSVariantArrayStackCompact();

    extern void TJSVariantArrayStackCompactNow();

    struct tTJSVariantArrayStackStats {
        tjs_uint AllocatedBlocks = 0;
        tjs_uint UsingBlocks = 0;
        tjs_uint AllocatedSlots = 0;
        tjs_uint UsingSlots = 0;
    };

    class tTJSInterCodeContext;
    class tTJSVariantArrayStack {
        friend class tTJSInterCodeContext;
        // The game and TVP bindings have distinct register stacks. Borrow
        // only active VM storage, never an address inside a suspended C++
        // activation. A nested script restores the outer site on unwinding.
        struct DiagnosticSite {
            tTJSInterCodeContext *context = nullptr;
            const tTJSVariant *registers = nullptr;
            const std::int32_t *instruction = nullptr;
        } ActiveSite;

        // Short scalar locals from returned frames are visible to a
        // register dump but never to a script reading a reused slot.
        static constexpr std::int64_t PreviewCapacity = 64;
        std::unique_ptr<tTJSVariant[]> Previews;
        std::int64_t LatestPreview = 0;
        std::int64_t ClearedThrough = 0;
        bool RememberLocal(tTJSVariant &slot);
        const tTJSVariant &DiagnosticValue(const tTJSVariant &slot) const;

        struct tVariantArray {
            tTJSVariant *Array;
            tjs_int Using;
            tjs_int Allocated;
            // Only [Using, RetiredEnd) can contain returned game values.
            tjs_int RetiredEnd;
        };

        tVariantArray *Arrays; // array of array
        tjs_int NumArraysAllocated;
        tjs_int NumArraysUsing;
        tVariantArray *Current;
        std::uint64_t CompactVariantArrayMagic;
        tjs_int OperationDisabledCount;
        tjs_int FrameCount = 0;
        const bool RetainFrames;
        mutable std::mutex MetadataMutex;

        void IncreaseVariantArray(tjs_int num);

        void DecreaseVariantArray();

        void InternalCompact();

    public:
        explicit tTJSVariantArrayStack(bool retainFrames = false);

        ~tTJSVariantArrayStack();

        tTJSVariant *Allocate(tjs_int num);

        bool MayRetain(tjs_int num) const;

        void Deallocate(tjs_int num, tTJSVariant *ptr, bool completed = true);

        // Owner VM only. Unlike registry compaction, this can run script.
        void ClearReturned();

        void Compact();

        tTJSVariantArrayStackStats Inspect() const;
    };
    //---------------------------------------------------------------------------
} // namespace TJS
