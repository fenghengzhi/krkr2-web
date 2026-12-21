#include "Precomp.h"
#include <emscripten/emscripten.h>
#include <stdlib.h>
#include <string.h>
#include "LzmaDec.h"
#include "Lzma2Dec.h"
#include "Xz.h"
#include "XzCrc64.h"
#include "7zCrc.h"

enum { page_size = 65536, dictionary_limit = 32 * 1024 * 1024 };
typedef struct {
    ISzAlloc allocator;
    unsigned dictionary_property;
} XzMemory;

// LZMA2 encodes the window in steps of 2 or 3 times a power of two.
// A block in a small member can never refer farther back than the entire
// output. Do not allocate a 64 MiB dictionary for a short startup script.
static SRes allocate_xz_block(CLzma2Dec *stream, Byte property, ISzAllocPtr alloc) {
    const XzMemory *memory = (const XzMemory *)alloc;
    if (property > 40) return SZ_ERROR_UNSUPPORTED;
    if (property > memory->dictionary_property) property = (Byte)memory->dictionary_property;
    if (property > 26) return SZ_ERROR_MEM; // property 26 is exactly 32 MiB
    return Lzma2Dec_Allocate(stream, property, alloc);
}

// Keep the pinned SDK source unchanged. Specialize the decoder's two
// policy hooks here, for every block and every concatenated stream.
// The SDK normally accepts reserved check IDs without verifying them.
#undef XzFlags_IsSupported
#define XzFlags_IsSupported(f) ((f) == XZ_CHECK_NO || (f) == XZ_CHECK_CRC32 || \
                                (f) == XZ_CHECK_CRC64 || (f) == XZ_CHECK_SHA256)
#define Lzma2Dec_Allocate allocate_xz_block
#include "XzDec.c"
#undef Lzma2Dec_Allocate

typedef struct {
    CLzmaDec stream;
    CXzUnpacker *xz;
    XzMemory memory;
    unsigned char input[page_size], output[page_size];
    unsigned available, cursor, produced;
    double remaining;
    int require_end;
} ZipLzma;
static void *allocate(ISzAllocPtr allocator, size_t size) { (void)allocator; return malloc(size); }
static void release(ISzAllocPtr allocator, void *pointer) { (void)allocator; free(pointer); }
static const ISzAlloc allocator = { allocate, release };

EMSCRIPTEN_KEEPALIVE ZipLzma *zip_xz_open(double size) {
    static int initialized;
    if (size < 0 || size > 9007199254740991.0) return NULL;
    if (!initialized) {
        CrcGenerateTable();
        Crc64GenerateTable();
        Sha256Prepare();
        initialized = 1;
    }
    ZipLzma *decoder = calloc(1, sizeof(*decoder));
    if (!decoder) return NULL;
    decoder->xz = calloc(1, sizeof(*decoder->xz));
    if (!decoder->xz) { free(decoder); return NULL; }
    decoder->remaining = size;
    decoder->memory.allocator = allocator;
    unsigned prop = 0;
    if (size > dictionary_limit) prop = 40;
    else while (((2u | (prop & 1)) << (prop / 2 + 11)) < size) prop++;
    decoder->memory.dictionary_property = prop;
    XzUnpacker_Construct(decoder->xz, &decoder->memory.allocator);
    return decoder;
}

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
EMSCRIPTEN_KEEPALIVE int zip_lz_step(ZipLzma *decoder, unsigned added, int last_input) {
    if (added > page_size || (added && decoder->available)) return -SZ_ERROR_PARAM;
    if (added) { decoder->available = added; decoder->cursor = 0; }
    if (decoder->xz) {
        // Offer one extra byte at EOF to distinguish a footer from
        // additional output, even for a declared empty file.
        SizeT input = decoder->available;
        SizeT output = decoder->remaining < page_size ? (SizeT)decoder->remaining + 1 : page_size;
        ECoderStatus status;
        SRes result = XzUnpacker_Code(decoder->xz, decoder->output, &output,
            decoder->input + decoder->cursor, &input, last_input, CODER_FINISH_ANY, &status);
        if (result != SZ_OK) return -result;
        if (output > decoder->remaining) return -SZ_ERROR_DATA;
        decoder->cursor += input; decoder->available -= input;
        decoder->produced = output; decoder->remaining -= output;
        if (last_input && !decoder->available && XzUnpacker_IsStreamWasFinished(decoder->xz))
            return decoder->remaining == 0 ? 1 : -SZ_ERROR_DATA;
        return 0;
    }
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
    if (decoder->xz) {
        XzUnpacker_Free(decoder->xz);
        free(decoder->xz);
    } else {
        LzmaDec_Free(&decoder->stream, &allocator);
    }
    free(decoder);
}
