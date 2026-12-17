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

    // Explicitly retain the Web runtime's six-bit shift count even when
    // operands are folded in C++ before a Wasm instruction is emitted.
    constexpr tTVInteger ShiftLeft(tTVInteger value, tTVInteger count) {
        return static_cast<tTVInteger>(static_cast<tjs_uint64>(value) << (count & 63));
    }
    constexpr tTVInteger ShiftRight(tTVInteger value, tTVInteger count) {
        return value >> (count & 63);
    }
    constexpr tTVInteger ShiftRightUnsigned(tTVInteger value, tTVInteger count) {
        return static_cast<tTVInteger>(static_cast<tjs_uint64>(value) >> (count & 63));
    }
} // namespace TJS::IntegerMath
