// Fixed-width arithmetic shared by the TJS constant folder and interpreter.
#pragma once

#include "tjsTypes.h"

namespace TJS::IntegerMath {
    // Keep the low 64 bits, including for negative operands. The return
    // conversion to the signed type is defined modulo 2^64 in C++20.
    constexpr tTVInteger Add(tTVInteger a, tTVInteger b) {
        return static_cast<tTVInteger>(static_cast<tjs_uint64>(a) + b);
    }
    constexpr tTVInteger Subtract(tTVInteger a, tTVInteger b) {
        return static_cast<tTVInteger>(static_cast<tjs_uint64>(a) - b);
    }
    constexpr tTVInteger Multiply(tTVInteger a, tTVInteger b) {
        return static_cast<tTVInteger>(static_cast<tjs_uint64>(a) * b);
    }
    constexpr tTVInteger Negate(tTVInteger value) {
        return Subtract(0, value);
    }

    // Callers check zero at the point required by the variant conversions.
    // INT64_MIN / -1 cannot be represented by Wasm i64.div_s. Its remainder
    // also needs an explicit path to avoid signed overflow in C++.
    constexpr tTVInteger Divide(tTVInteger a, tTVInteger b) {
        return b == -1 ? Negate(a) : a / b;
    }
    constexpr tTVInteger Remainder(tTVInteger a, tTVInteger b) {
        return b == -1 ? 0 : a % b;
    }

    // The stock Win32 runtime takes a signed 32-bit count. Its 64-bit
    // shifts exhaust the value at 64. Model negative counts as short
    // shifts based on the observed 1 << -1 == 2147483648 in 2.32r2.
    constexpr tjs_int32 ShiftCount(tTVInteger count) {
        const auto n = static_cast<tjs_int32>(count);
        return n < 0 ? (n & 31) : n;
    }
    constexpr tTVInteger ShiftLeft(tTVInteger value, tTVInteger count) {
        const auto n = ShiftCount(count);
        if (n >= 64) return 0;
        return static_cast<tTVInteger>(static_cast<tjs_uint64>(value) << n);
    }
    constexpr tTVInteger ShiftRight(tTVInteger value, tTVInteger count) {
        const auto n = ShiftCount(count);
        return value >> (n >= 64 ? 63 : n);
    }
    constexpr tTVInteger ShiftRightUnsigned(tTVInteger value, tTVInteger count) {
        const auto n = ShiftCount(count);
        if (n >= 64) return 0;
        return static_cast<tTVInteger>(static_cast<tjs_uint64>(value) >> n);
    }
} // namespace TJS::IntegerMath
