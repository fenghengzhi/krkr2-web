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

    class tTJSVariantArrayStack {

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
