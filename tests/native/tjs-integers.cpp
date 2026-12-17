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
    unsigned pairs = 0, shifts = 0;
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
        for (int n = 0; n < 64; ++n) {
            const Wide power = Wide(1) << n;
            const Wide floor = x / power - (x % power < 0);
            const Wide logical = (x < 0 ? x + modulus : x) / power;
            assert(math::ShiftLeft(a, n) == wrap(x * power));
            assert(math::ShiftRight(a, n) == floor);
            assert(math::ShiftRightUnsigned(a, n) == wrap(logical));
            ++shifts;
        }
    }
    std::cout << pairs << " operand pairs and " << shifts << " shift cases matched\n";
}
