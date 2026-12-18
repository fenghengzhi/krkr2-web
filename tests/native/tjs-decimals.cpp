// A separate check of the portable arithmetic on the hosted x86-64 runner.
// Only the original Windows player provides the historical compatibility data.
#include "tjsDecimal.h"
#include <bit>
#include <cassert>
#include <cstdlib>
#include <iostream>
#include <random>
#include <string>

using TJS::Decimal::AtUpperLimit;
static_assert(std::numeric_limits<long double>::digits == 64);
static_assert(std::numeric_limits<long double>::max_exponent > 1024);

double reference(std::uint64_t digits, int power) {
    // Materialize the extended product before converting to binary64.
    const volatile long double product = digits * (power == 289 ? 1e289L : 1e290L);
    if(product >= 0x1p1024L)
        return std::numeric_limits<double>::infinity();
    if(product >= 0x1p1023L) {
        const long double units = std::floor(std::ldexp(product, -971));
        return std::ldexp(static_cast<double>(units), 971);
    }
    return static_cast<double>(product);
}

int main() {
    unsigned checked = 0;
    const auto check = [&](const std::string &token, double expected) {
        char *end = nullptr;
        const double rounded = std::strtod(token.c_str(), &end);
        assert(end == token.c_str() + token.size());
        const auto actual = AtUpperLimit(token, rounded);
        if(std::bit_cast<std::uint64_t>(actual) != std::bit_cast<std::uint64_t>(expected)) {
            std::cerr << token << std::hexfloat << " expected " << expected << " got " << actual << '\n';
            std::exit(1);
        }
        ++checked;
    };
    std::mt19937_64 random(0x23202);
    for(const int power : {289, 290}) {
        const auto compare = [&](std::uint64_t digits) {
            const auto value = reference(digits, power);
            const std::string number = std::to_string(digits);
            check(number + "e" + std::to_string(power), value);
            check("-0." + number + "99999E+" + std::to_string(power + 19), -value);
        };
        compare(1000000000000000000ULL);
        compare(9999999999999999999ULL);
        for(int i = 0; i < 16384; ++i) {
            // Sample the entire decimal order, then concentrate on the
            // finite part of order 308 and the last binary exponent in 307.
            compare(1000000000000000000ULL + random() % 9000000000000000000ULL);
            compare(power == 289 ? 8900000000000000000ULL + random() % 1100000000000000000ULL
                                 : 1000000000000000000ULL + random() % 800000000000000000ULL);
        }
        const std::uint64_t boundary = power == 289 ? 8988465674311579538ULL : 1797693134862315907ULL;
        for(int i = -4096; i <= 4096; ++i)
            compare(boundary + i);
    }
    for(const char *token : {"-0.0", "1e-309", "9007199254740995.0", "9.99999999999999999e306",
                              "-1e309", "1e99999999999999999999999", "0x1.fffffffffffffp1023"})
        check(token, std::strtod(token, nullptr));
    std::cout << checked << " signed decimal and control conversions matched\n";
}
