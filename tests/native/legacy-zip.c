/* Hosted fixture author. Only the compressed payload goes to stdout, after
 * the independent C library has decoded and compared every byte. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "implode.h"
#include "reduce.h"
#include "shrink.h"

int main(int argc, char **argv) {
    if (argc != 4) return 1;
    int method = atoi(argv[1]), flags = atoi(argv[2]);
    size_t size = strtoul(argv[3], NULL, 10);
    if (size > 4 * 1024 * 1024 || method < 1 || method > 6 ||
        (flags & ~6) || (method != 6 && flags)) return 2;
    size_t cap = 4 * size + 16384, length = 0, used = 0, written = size;
    uint8_t *plain = malloc(size + 1), *packed = malloc(cap), *copy = malloc(size + 1);
    if (!plain || !packed || !copy || fread(plain, 1, size, stdin) != size ||
        fgetc(stdin) != EOF || ferror(stdin)) return 3;
    if (method == 1) {
        if (!hwshrink(plain, size, packed, cap, &length) ||
            hwunshrink(packed, length, &used, copy, size, &written) != HWUNSHRINK_OK)
            return 4;
    } else if (method == 6) {
        if (!hwimplode(plain, size, flags & 2, flags & 4, packed, cap, &length) ||
            hwexplode(packed, length, size, flags & 2, flags & 4, false, &used, copy) != HWEXPLODE_OK)
            return 5;
    } else {
        if (!hwreduce(plain, size, method - 1, packed, cap, &length) ||
            hwexpand(packed, length, size, method - 1, &used, copy) != HWEXPAND_OK)
            return 6;
    }
    if (used != length || written != size || memcmp(plain, copy, size)) return 7;
    if (fwrite(packed, 1, length, stdout) != length || fflush(stdout)) return 8;
    free(copy);
    free(packed);
    free(plain);
    return 0;
}
