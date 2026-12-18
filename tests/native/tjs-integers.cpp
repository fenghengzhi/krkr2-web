// Hosted Linux control for the production arithmetic. Use wider signed
// arithmetic for the reference so even the overflowing products are exact.
#include "tjsInteger.h"
#include <cassert>
#include <iostream>
#include <limits>

namespace math = TJS::IntegerMath;
using Wide = __int128;
using Int = tTVInteger;
constexpr Int low = std::numeric_limits<Int>::min();
constexpr Int high = std::numeric_limits<Int>::max();
constexpr Wide modulus = Wide(1) << 64;

Int wrap(Wide x) {
    x %= modulus;
    if (x < low) x += modulus;
    if (x > high) x -= modulus;
    return static_cast<Int>(x);
}

int main() {
    static_assert(math::Divide(low, -1) == low && math::Remainder(low, -1) == 0);
    static_assert(math::ShiftLeft(1, 63) == low && math::Negate(low) == low);
    constexpr Int inputs[] = {low, low + 1, -9007199254740993LL, -4294967296LL,
        -2147483648LL, -37, -1, 0, 1, 3, 37, 2147483648LL, 4294967297LL, 9007199254740993LL, high - 1, high};
    // Count conversions and out-of-range behavior are separate from the
    // normal 0..63 sweep. The wide reference can shift by 64 safely.
    constexpr struct { Int count, distance; } boundaries[] = {
        {64, 64}, {65, 64}, {127, 64}, {255, 31}, {256, 0},
        {128, 0}, {129, 1}, {159, 31}, {160, 0}, {191, 31}, {192, 0}, {254, 30},
        {287, 31}, {288, 32}, {319, 63}, {320, 64},
        {-128, 0}, {-129, 64}, {-191, 64}, {-192, 64}, {-193, 63}, {-224, 32}, {-257, 31},
        {-1, 31}, {-2, 30}, {-31, 1}, {-32, 0}, {-33, 31}, {-64, 0}, {-65, 31},
        {-2147483648LL, 0}, {2147483647, 31}, {4294967295LL, 31},
        {4294967296LL, 0}, {4294967329LL, 33}, {-4294967232LL, 64},
        {9007199254740993LL, 1}, {low, 0}, {high, 31}
    };
    unsigned pairs = 0, shifts = 0, extra = 0;
    for (Int a : inputs) {
        const Wide x = a;
        assert(math::Negate(a) == wrap(-x));
        for (Int b : inputs) {
            assert(math::Add(a, b) == wrap(x + b));
            assert(math::Subtract(a, b) == wrap(x - b));
            assert(math::Multiply(a, b) == wrap(x * b));
            if (b) {
                assert(math::Divide(a, b) == wrap(x / b));
                assert(math::Remainder(a, b) == x % b);
            }
            ++pairs;
        }
        const auto check = [&](Int count, Int distance) {
            const Wide power = Wide(1) << distance;
            const Wide floor = x / power - (x % power < 0);
            const Wide logical = (x < 0 ? x + modulus : x) / power;
            assert(math::ShiftLeft(a, count) == wrap(x * power));
            assert(math::ShiftRight(a, count) == floor);
            assert(math::ShiftRightUnsigned(a, count) == wrap(logical));
        };
        for (int n = 0; n < 64; ++n) {
            check(n, n);
            ++shifts;
        }
        for (const auto &row : boundaries) {
            check(row.count, row.distance);
            ++extra;
        }
    }
    std::cout << pairs << " operand pairs and " << shifts << " shift cases matched\n";
    std::cout << extra << " extended shift cases matched\n";
}
