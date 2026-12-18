// TJS 2.32 decimal input at the upper limit of binary64.
#pragma once

#include <bit>
#include <cmath>
#include <cstdint>
#include <limits>
#include <string_view>

namespace TJS::Decimal {
    static_assert(std::numeric_limits<double>::is_iec559 &&
                  std::numeric_limits<double>::digits == 53 &&
                  std::numeric_limits<double>::max_exponent == 1024);
    constexpr int upperOrder = std::numeric_limits<double>::max_exponent10;
    constexpr int decimalDigits = std::numeric_limits<std::uint64_t>::digits10;
    static_assert(upperOrder == 308 && decimalDigits == 19);

    // Return the two halves of a 64-by-64 product without relying on a
    // compiler extension for 128-bit integers in the WebAssembly build.
    struct Product {
        std::uint64_t high, low;
    };
    inline Product Multiply(std::uint64_t a, std::uint64_t b) {
        const std::uint64_t a0 = std::uint32_t(a), a1 = a >> 32;
        const std::uint64_t b0 = std::uint32_t(b), b1 = b >> 32;
        const auto p00 = a0 * b0, p10 = a1 * b0, p01 = a0 * b1;
        const auto middle = (p00 >> 32) + std::uint32_t(p10) + std::uint32_t(p01);
        return {a1 * b1 + (p10 >> 32) + (p01 >> 32) + (middle >> 32),
                (middle << 32) | std::uint32_t(p00)};
    }

    inline bool RoundUp(std::uint64_t kept, std::uint64_t low, int shift) {
        const auto half = std::uint64_t(1) << (shift - 1);
        const auto dropped = low & ((half << 1) - 1);
        return dropped > half || (dropped == half && (kept & 1));
    }

    // Model the saved 2.32r2 values without depending on host long double.
    // m has exactly 19 digits. The factors are the nearest integers to
    // 10^289 / 2^897 and 10^290 / 2^900, each with 64 significant bits.
    inline double UpperMagnitude(std::uint64_t m, bool lastOrder) {
        const auto factor = lastOrder ? 0xa42e74f3d032f526ULL : 0x83585d8fd9c25db8ULL;
        const auto [high, low] = Multiply(m, factor);
        // 10^18 <= m < 10^19, so the product occupies 123..127 bits.
        const int shift = 64 - std::countl_zero(high);
        int exponent = (lastOrder ? 900 : 897) + shift + 63;
        auto extended = (high << (64 - shift)) | (low >> shift);
        if(RoundUp(extended, low, shift))
            ++extended;
        if(extended == 0) { // rounding carried into the next exponent
            extended = std::uint64_t(1) << 63;
            ++exponent;
        }

        // The last *binary* exponent already begins at 8.988...e307.
        // There, discard the low 11 bits even above the overflow midpoint.
        // Below it the intermediate is rounded to nearest, ties to even.
        if(exponent > 1023)
            return std::numeric_limits<double>::infinity();
        auto units = extended >> 11;
        if(exponent < 1023 && RoundUp(units, extended, 11))
            ++units;
        return std::ldexp(static_cast<double>(units), exponent - 52);
    }

    // token is the prefix actually consumed by strtod, after TJS lexing.
    // Only the two upper decimal orders use this compatibility conversion.
    inline double AtUpperLimit(std::string_view token, double rounded) {
        if(!(std::abs(rounded) >= 1e307))
            return rounded;
        if(!token.empty() && (token.front() == '-' || token.front() == '+'))
            token.remove_prefix(1);
        std::uint64_t mantissa = 0;
        int kept = 0;
        std::int64_t digits = 0, point = -1, leading = 0;
        for(; !token.empty(); token.remove_prefix(1)) {
            const char ch = token.front();
            if(ch == '.' && point < 0) {
                point = digits;
                continue;
            }
            if(ch < '0' || ch > '9')
                break;
            ++digits;
            if(!kept && ch == '0')
                ++leading;
            else if(kept < decimalDigits) {
                mantissa = mantissa * 10 + (ch - '0');
                ++kept;
            }
        }
        if(!kept)
            return rounded;
        std::int64_t order = (point < 0 ? digits : point) - leading - 1;
        if(!token.empty()) {
            if(token.front() != 'e' && token.front() != 'E')
                return rounded;
            token.remove_prefix(1);
            const bool negative = !token.empty() && token.front() == '-';
            if(negative || (!token.empty() && token.front() == '+'))
                token.remove_prefix(1);
            std::int64_t exponent = 0;
            for(const char ch : token) {
                // Once the exponent exceeds the entire significand length
                // plus 308, moving the decimal point cannot reach either order.
                if(ch < '0' || ch > '9' || exponent > digits + upperOrder)
                    return rounded;
                exponent = exponent * 10 + (ch - '0');
            }
            order += negative ? -exponent : exponent;
        }
        if(order < upperOrder - 1 || order > upperOrder)
            return rounded;
        for(; kept < decimalDigits; ++kept)
            mantissa *= 10;
        return std::copysign(UpperMagnitude(mantissa, order == upperOrder), rounded);
    }
} // namespace TJS::Decimal
