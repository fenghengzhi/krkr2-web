// TJS 2.32 decimal input at the upper limit of binary64.
#pragma once

#include <array>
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
    constexpr int decimalShift = upperOrder + 1 - decimalDigits;
    constexpr int unitExponent = std::numeric_limits<double>::max_exponent -
        std::numeric_limits<double>::digits;
    static_assert(decimalShift == 290 && unitExponent == 971);

    // A finite value of decimal order 308 lies in [2^1023, 2^1024).
    // All representable values there are integer multiples of 2^971.
    // For 19 significant digits m, take the whole number of those units:
    //   (m * 10^290) / 2^971 = (m * 5^290) / 2^681.
    // Use exact integer arithmetic even if libc rounded the token to infinity.
    inline double UpperMagnitude(std::uint64_t m) {
        // 64 + ceil(log2(5^290)) bits fit into 24 little-endian limbs.
        std::array<std::uint32_t, 24> words{};
        words[0] = static_cast<std::uint32_t>(m);
        words[1] = static_cast<std::uint32_t>(m >> 32);
        auto multiply = [&](std::uint32_t factor) {
            std::uint64_t carry = 0;
            for(auto &word : words) {
                carry += std::uint64_t(word) * factor;
                word = static_cast<std::uint32_t>(carry);
                carry >>= 32;
            }
        };
        for(int i = 0; i < 22; ++i)
            multiply(1220703125); // 5^13
        multiply(625); // 5^4

        constexpr int shift = (unitExponent - decimalShift) % 32;
        constexpr int first = (unitExponent - decimalShift) / 32;
        const auto units = (std::uint64_t(words[first]) >> shift) |
            (std::uint64_t(words[first + 1]) << (32 - shift)) |
            (std::uint64_t(words[first + 2]) << (64 - shift));
        if(units >= (std::uint64_t(1) << 53))
            return std::numeric_limits<double>::infinity();
        return std::ldexp(static_cast<double>(units), unitExponent);
    }

    // The 2.32r2 saved values distinguish 19 significant digits but group
    // finer neighbours at the finite limit. This is a compatibility model
    // for the last decimal order only. Keep libc's result everywhere else.
    // token is the prefix actually consumed by strtod, after TJS lexing.
    inline double AtUpperLimit(std::string_view token, double rounded) {
        if(!(std::abs(rounded) >= 1e308))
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
                // plus 308, moving the decimal point cannot reach this order.
                if(ch < '0' || ch > '9' || exponent > digits + upperOrder)
                    return rounded;
                exponent = exponent * 10 + (ch - '0');
            }
            order += negative ? -exponent : exponent;
        }
        if(order != upperOrder)
            return rounded;
        for(; kept < decimalDigits; ++kept)
            mantissa *= 10;
        return std::copysign(UpperMagnitude(mantissa), rounded);
    }
} // namespace TJS::Decimal
