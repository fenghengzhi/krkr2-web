/* Hosted ordinary format author. System liblzma independently writes and
 * reads a size-terminated LZMA1EXT stream; the product uses 7-Zip's decoder. */
#include <lzma.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(void) {
    enum { limit = 512 * 1024 };
    unsigned char *plain = malloc(limit), *packed = malloc(limit * 2), *readback = malloc(limit);
    if (!plain || !packed || !readback) return 1;
    size_t size = fread(plain, 1, limit, stdin);
    if (ferror(stdin) || fgetc(stdin) != EOF) return 2;
    lzma_options_lzma options;
    if (lzma_lzma_preset(&options, 6)) return 3;
    options.dict_size = 65536;
    options.ext_flags = 0;
    options.ext_size_low = size; options.ext_size_high = 0;
    lzma_filter filters[] = {{ LZMA_FILTER_LZMA1EXT, &options }, { LZMA_VLI_UNKNOWN, NULL }};
    uint32_t properties_size = 0;
    unsigned char header[9] = { 9, 4, 5, 0 };
    if (lzma_properties_size(&properties_size, &filters[0]) != LZMA_OK || properties_size != 5 ||
        lzma_properties_encode(&filters[0], header + 4) != LZMA_OK) return 4;
    size_t packed_size = 0;
    if (lzma_raw_buffer_encode(filters, NULL, plain, size, packed, &packed_size, limit * 2) != LZMA_OK) return 5;
    size_t input = 0, output = 0;
    if (lzma_raw_buffer_decode(filters, NULL, packed, &input, packed_size, readback, &output, limit) != LZMA_OK ||
        input != packed_size || output != size || memcmp(plain, readback, size)) return 6;
    fprintf(stderr, "liblzma %s; LZMA1EXT without end marker; input=%zu packed=%zu; exact readback\n",
        lzma_version_string(), size, packed_size);
    if (fwrite(header, 1, sizeof(header), stdout) != sizeof(header) ||
        fwrite(packed, 1, packed_size, stdout) != packed_size) return 7;
    free(plain); free(packed); free(readback);
    return 0;
}
