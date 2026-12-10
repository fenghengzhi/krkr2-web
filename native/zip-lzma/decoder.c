#include <emscripten/emscripten.h>
#include <stdlib.h>
#include <string.h>
#include "LzmaDec.h"

enum { page_size = 65536, dictionary_limit = 32 * 1024 * 1024 };
typedef struct {
    CLzmaDec stream;
    unsigned char input[page_size], output[page_size];
    unsigned available, cursor, produced;
    double remaining;
    int require_end;
} ZipLzma;
static void *allocate(ISzAllocPtr allocator, size_t size) { (void)allocator; return malloc(size); }
static void release(ISzAllocPtr allocator, void *pointer) { (void)allocator; free(pointer); }
static const ISzAlloc allocator = { allocate, release };

EMSCRIPTEN_KEEPALIVE ZipLzma *zip_lz_open(unsigned property, unsigned dictionary, double size, int require_end) {
    if (property >= 225 || size < 0 || size > 9007199254740991.0) return NULL;
    unsigned char properties[5] = { property, dictionary, dictionary >> 8, dictionary >> 16, dictionary >> 24 };
    ZipLzma *decoder = calloc(1, sizeof(*decoder));
    if (!decoder) return NULL;
    LzmaDec_Construct(&decoder->stream);
    if (LzmaDec_AllocateProbs(&decoder->stream, properties, 5, &allocator) != SZ_OK) {
        free(decoder); return NULL;
    }
    // The SDK's one-call interface also permits a dictionary containing only
    // the complete output. Small files need not allocate an unused huge window.
    double needed = size < decoder->stream.prop.dicSize ? size : decoder->stream.prop.dicSize;
    if (needed > dictionary_limit) {
        LzmaDec_FreeProbs(&decoder->stream, &allocator); free(decoder); return NULL;
    }
    decoder->stream.dicBufSize = needed > 0 ? (SizeT)needed : 1;
    decoder->stream.dic = malloc(decoder->stream.dicBufSize);
    if (!decoder->stream.dic) {
        LzmaDec_FreeProbs(&decoder->stream, &allocator); free(decoder); return NULL;
    }
    decoder->remaining = size; decoder->require_end = require_end;
    LzmaDec_Init(&decoder->stream);
    return decoder;
}
EMSCRIPTEN_KEEPALIVE unsigned char *zip_lz_input(ZipLzma *decoder) { return decoder->input; }
EMSCRIPTEN_KEEPALIVE unsigned char *zip_lz_output(ZipLzma *decoder) { return decoder->output; }
EMSCRIPTEN_KEEPALIVE unsigned zip_lz_remaining(ZipLzma *decoder) { return decoder->available; }
EMSCRIPTEN_KEEPALIVE unsigned zip_lz_produced(ZipLzma *decoder) { return decoder->produced; }

// Return 1 only after the declared output size and the SDK finish status agree.
// ZIP bit 1 distinguishes an EOS marker from the ordinary size-terminated form.
EMSCRIPTEN_KEEPALIVE int zip_lz_step(ZipLzma *decoder, unsigned added) {
    if (added > page_size || (added && decoder->available)) return -SZ_ERROR_PARAM;
    if (added) { decoder->available = added; decoder->cursor = 0; }
    CLzmaDec *stream = &decoder->stream;
    if (stream->dicPos == stream->dicBufSize) stream->dicPos = 0;
    const SizeT before = stream->dicPos;
    SizeT input = decoder->available;
    SizeT output = decoder->remaining < page_size ? (SizeT)decoder->remaining : page_size;
    if (output > stream->dicBufSize - before) output = stream->dicBufSize - before;
    ELzmaStatus status;
    SRes result = LzmaDec_DecodeToDic(stream, before + output, decoder->input + decoder->cursor, &input,
        decoder->remaining <= output ? LZMA_FINISH_END : LZMA_FINISH_ANY, &status);
    output = stream->dicPos - before;
    memcpy(decoder->output, stream->dic + before, output);
    decoder->cursor += input; decoder->available -= input;
    decoder->produced = output; decoder->remaining -= output;
    if (result != SZ_OK) return -result;
    if (status == LZMA_STATUS_FINISHED_WITH_MARK)
        return decoder->remaining == 0 && decoder->require_end ? 1 : -SZ_ERROR_DATA;
    if (!decoder->remaining && !decoder->require_end && status == LZMA_STATUS_MAYBE_FINISHED_WITHOUT_MARK)
        return 1;
    return 0;
}
EMSCRIPTEN_KEEPALIVE void zip_lz_close(ZipLzma *decoder) {
    LzmaDec_Free(&decoder->stream, &allocator); free(decoder);
}
