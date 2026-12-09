#include <emscripten/emscripten.h>
#include <stdlib.h>
#include <string.h>
#include "bzlib.h"

enum { buffer_size = 65536 };

typedef struct {
    bz_stream stream;
    unsigned char input[buffer_size];
    unsigned char output[buffer_size];
} ZipDecoder;

/* libbz2's no-stdio build calls this only for an internal invariant. */
void bz_internal_error(int error) {
    (void)error;
    __builtin_trap();
}

EMSCRIPTEN_KEEPALIVE ZipDecoder *zip_bz_open(void) {
    ZipDecoder *decoder = calloc(1, sizeof(*decoder));
    if (!decoder) return NULL;
    if (BZ2_bzDecompressInit(&decoder->stream, 0, 0) != BZ_OK) {
        free(decoder);
        return NULL;
    }
    return decoder;
}

EMSCRIPTEN_KEEPALIVE unsigned char *zip_bz_input(ZipDecoder *decoder) { return decoder->input; }
EMSCRIPTEN_KEEPALIVE unsigned char *zip_bz_output(ZipDecoder *decoder) { return decoder->output; }
EMSCRIPTEN_KEEPALIVE unsigned zip_bz_remaining(ZipDecoder *decoder) { return decoder->stream.avail_in; }
EMSCRIPTEN_KEEPALIVE unsigned zip_bz_produced(ZipDecoder *decoder) { return buffer_size - decoder->stream.avail_out; }

/* A single ZIP extent may contain concatenated bzip2 streams. Preserve the
 * unread portion of the input page when starting the next one. */
EMSCRIPTEN_KEEPALIVE int zip_bz_next(ZipDecoder *decoder) {
    bz_stream *stream = &decoder->stream;
    char *next = stream->next_in;
    unsigned remaining = stream->avail_in;
    int status = BZ2_bzDecompressEnd(stream);
    if (status != BZ_OK) return status;
    memset(stream, 0, sizeof(*stream));
    status = BZ2_bzDecompressInit(stream, 0, 0);
    stream->next_in = next;
    stream->avail_in = remaining;
    return status;
}

EMSCRIPTEN_KEEPALIVE int zip_bz_step(ZipDecoder *decoder, unsigned added) {
    bz_stream *stream = &decoder->stream;
    if (added > buffer_size || (added && stream->avail_in)) return BZ_PARAM_ERROR;
    if (added || !stream->next_in) {
        stream->next_in = (char *)decoder->input;
        stream->avail_in = added;
    }
    stream->next_out = (char *)decoder->output;
    stream->avail_out = buffer_size;
    return BZ2_bzDecompress(stream);
}

EMSCRIPTEN_KEEPALIVE void zip_bz_close(ZipDecoder *decoder) {
    if (decoder->stream.state) BZ2_bzDecompressEnd(&decoder->stream);
    free(decoder);
}
