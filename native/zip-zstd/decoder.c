#include <emscripten/emscripten.h>
#include <stdlib.h>
#include <zstd.h>
#include <zstd_errors.h>

enum { page_size = 65536 };
typedef struct {
    ZSTD_DCtx *context;
    unsigned char input[page_size];
    unsigned char output[page_size];
    ZSTD_inBuffer in;
    size_t produced;
} ZipZstd;

EMSCRIPTEN_KEEPALIVE ZipZstd *zip_zstd_open(void) {
    ZipZstd *decoder = calloc(1, sizeof(*decoder));
    if (!decoder) return NULL;
    decoder->context = ZSTD_createDCtx();
    if (!decoder->context ||
        ZSTD_isError(ZSTD_DCtx_setParameter(decoder->context, ZSTD_d_windowLogMax, 26))) {
        ZSTD_freeDCtx(decoder->context);
        free(decoder);
        return NULL;
    }
    decoder->in.src = decoder->input;
    return decoder;
}

EMSCRIPTEN_KEEPALIVE unsigned char *zip_zstd_input(ZipZstd *decoder) { return decoder->input; }
EMSCRIPTEN_KEEPALIVE unsigned char *zip_zstd_output(ZipZstd *decoder) { return decoder->output; }
EMSCRIPTEN_KEEPALIVE size_t zip_zstd_produced(ZipZstd *decoder) { return decoder->produced; }
EMSCRIPTEN_KEEPALIVE size_t zip_zstd_remaining(ZipZstd *decoder) { return decoder->in.size - decoder->in.pos; }

/* A completed frame may leave input for the next frame in this same page.
 * A call with no new input can still drain buffered output at the end. */
EMSCRIPTEN_KEEPALIVE int zip_zstd_step(ZipZstd *decoder, unsigned added) {
    if (added > page_size || (added && decoder->in.pos != decoder->in.size)) return -1;
    if (added) {
        decoder->in.pos = 0;
        decoder->in.size = added;
    }
    ZSTD_outBuffer out = { decoder->output, page_size, 0 };
    size_t result = ZSTD_decompressStream(decoder->context, &out, &decoder->in);
    decoder->produced = out.pos;
    if (!ZSTD_isError(result)) return result == 0 ? 1 : 0;
    switch (ZSTD_getErrorCode(result)) {
        case ZSTD_error_memory_allocation: return -2;
        case ZSTD_error_frameParameter_windowTooLarge: return -3;
        default: return -1;
    }
}

EMSCRIPTEN_KEEPALIVE void zip_zstd_close(ZipZstd *decoder) {
    ZSTD_freeDCtx(decoder->context);
    free(decoder);
}
