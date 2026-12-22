#include "Precomp.h"
#include <emscripten/emscripten.h>
#include <stdlib.h>
#include <string.h>
#include "LzmaDec.h"
#include "Lzma2Dec.h"
#include "Xz.h"
#include "XzCrc64.h"
#include "7zCrc.h"
#include "Ppmd8.h"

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
    IByteIn reader;
    CPpmd8 model;
    unsigned order, restore;
    int initialized, overread;
    const Byte *next;
    unsigned left;
} ZipPpmd;

typedef struct {
    CLzmaDec stream;
    CXzUnpacker *xz;
    ZipPpmd *ppmd;
    XzMemory memory;
    unsigned char input[page_size], output[page_size];
    unsigned available, cursor, produced;
    double remaining;
    int require_end;
} ZipLzma;
static void *allocate(ISzAllocPtr allocator, size_t size) { (void)allocator; return malloc(size); }
static void release(ISzAllocPtr allocator, void *pointer) { (void)allocator; free(pointer); }
static const ISzAlloc allocator = { allocate, release };

static Byte ppmd_byte(IByteInPtr input) {
    ZipPpmd *p = (ZipPpmd *)input; // reader is the first member
    if (!p->left) { p->overread = 1; return 0; }
    p->left--;
    return *p->next++;
}

EMSCRIPTEN_KEEPALIVE ZipLzma *zip_ppmd_open(unsigned order, unsigned memory_mib, unsigned restore, double size) {
    if (order < PPMD8_MIN_ORDER || order > PPMD8_MAX_ORDER || !memory_mib ||
        memory_mib > (dictionary_limit >> 20) || restore > PPMD8_RESTORE_METHOD_CUT_OFF ||
        size < 0 || size > 9007199254740991.0) return NULL;
    ZipLzma *decoder = calloc(1, sizeof(*decoder));
    if (!decoder) return NULL;
    ZipPpmd *p = calloc(1, sizeof(*p));
    if (!p) { free(decoder); return NULL; }
    Ppmd8_Construct(&p->model);
    if (!Ppmd8_Alloc(&p->model, memory_mib << 20, &allocator)) {
        free(p); free(decoder); return NULL;
    }
    p->reader.Read = ppmd_byte;
    p->model.Stream.In = &p->reader;
    p->order = order;
    p->restore = restore;
    decoder->ppmd = p;
    decoder->remaining = size;
    return decoder;
}

static int ppmd_step(ZipLzma *decoder, unsigned added, int last_input) {
    ZipPpmd *p = decoder->ppmd;
    if (added > page_size - decoder->available || (added && decoder->cursor)) return -SZ_ERROR_PARAM;
    p->next = decoder->input + decoder->cursor;
    p->left = decoder->available + added;
    decoder->produced = 0;
    if (!p->initialized) {
        if (p->left < 4 || !Ppmd8_Init_RangeDec(&p->model)) return -SZ_ERROR_DATA;
        Ppmd8_Init(&p->model, p->order, p->restore);
        p->initialized = 1;
    }
    for (;;) {
        // DecodeSymbol is synchronous. Leave enough bytes for normalizing
        // the 32-bit range at every order down to the root before starting
        // another symbol. A final page must never borrow bytes from the
        // data descriptor or another member, even to read the end marker.
        if (!last_input && p->left < 128) {
            memmove(decoder->input, p->next, p->left);
            decoder->cursor = 0;
            decoder->available = p->left;
            return 2;
        }
        if (decoder->produced == page_size) {
            decoder->cursor = (unsigned)(p->next - decoder->input);
            decoder->available = p->left;
            return 0;
        }
        const int symbol = Ppmd8_DecodeSymbol(&p->model);
        if (p->overread) return -SZ_ERROR_DATA;
        if (symbol == PPMD8_SYM_END) {
            decoder->available = p->left;
            return !decoder->remaining && Ppmd8_RangeDec_IsFinishedOK(&p->model) ? 1 : -SZ_ERROR_DATA;
        }
        if (symbol < 0 || decoder->remaining < 1) return -SZ_ERROR_DATA;
        decoder->output[decoder->produced++] = (Byte)symbol;
        decoder->remaining--;
    }
}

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
    if (decoder->ppmd) return ppmd_step(decoder, added, last_input);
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
    if (decoder->ppmd) {
        Ppmd8_Free(&decoder->ppmd->model, &allocator);
        free(decoder->ppmd);
    } else if (decoder->xz) {
        XzUnpacker_Free(decoder->xz);
        free(decoder->xz);
    } else {
        LzmaDec_Free(&decoder->stream, &allocator);
    }
    free(decoder);
}
