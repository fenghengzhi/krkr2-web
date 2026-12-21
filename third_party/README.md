# Vendored sources

The project builds these sources directly. It does not link libraries from the neighboring `kirikiroid2-web` checkout or require vcpkg at build time.

| Directory | Source snapshot | License |
| --- | --- | --- |
| `tjs2/` | `kirikiroid2-web`, revision `6622499f70c3b30240d34d73d757c8adff45248f`, `cpp/core/tjs2/`; original file hashes in `tjs2/source.json` | See `tjs2/LICENSE` and source headers |
| `fmt/` | fmt 11.2.0, local vcpkg source snapshot | `fmt/LICENSE` |
| `oniguruma/` | Oniguruma 6.9.10, local vcpkg source snapshot | `oniguruma/COPYING` |
| `boost/` | Boost 1.88.0 UTF conversion headers and configuration dependency closure | `boost/LICENSE` |

Local changes to the TJS snapshot:

- Both anonymous expression cache lookups in `tjsScriptCache.cpp` retain the active script block while nested game code runs. Replacing a cache entry during a KAG callback can then release the cached reference safely.
- In low memory mode, `tjsObject.cpp/h` keep the native single symbol chain and its enumeration order. Large objects can use a bounded membership filter and non-owning predecessor pointers. Lookups verify names and apply the original move-to-front rule on hits.

- The grammar emits the 2.32r2 compound right shifts observed on Windows. `>>=` zero-fills and `>>>=` sign-extends. The ordinary shift operators and VM opcode identities remain distinct. `tjsInteger.h` models signed Win32 shift counts with bounded operations. The evidence and limits are in [decision 250](../docs/decisions/250-route-shifts-and-saves.md).
- `tjsInteger.h` shares fixed-width arithmetic across folding and runtime operations, including signed division at the lower integer limit. Integer token accumulation uses unsigned arithmetic. Compound numeric assignments convert operands before releasing their source. Bytecode and KBAD select the four-byte integer range by its format width. KBAD writes small negative integers using the existing single-byte tags.
- Conditional compilation keeps its own signed 32-bit expressions. The preprocessor detects missing delimiters and zero divisors, skips inactive assignments, and lets host cancellation unwind through the parser.
- Decimal real tokens use the Web C library’s `strtod` on the ASCII token extracted by the TJS lexer. The original 2.32 Windows configuration uses `wcstod`. For decimal order 308, `tjsDecimal.h` models the observed upper boundary with 19 digits and integer scaling. The original runtime's full rounding algorithm remains unconfirmed. The bytecode constant pool uses the same bitwise real identity as the source compiler, including the sign of zero. The original snapshot hashes remain recorded in `tjs2/source.json`.
- The class compiler accounts for temporaries used to evaluate the base class expression. This preserves qualified names such as `Window.PassThroughDrawDevice` in the frame size recorded in exported bytecode.

- `tjsVariantString.h` copies appends by explicit length, rebinds an internal source offset after long-buffer relocation, and publishes the new length only after allocation succeeds. This fixes self/substring append alias corruption exposed by the real selector boundary fixture's `value += value`; hosted native header and source/bytecode regressions cover short/long transitions, forced relocation and allocation failure without changing the original string.
- `tjsObject.cpp/h` add non-owning identity observers distinct from resource invalidation observers. Identity survives explicit invalidate and legitimate finalizer resurrection, closes before actual deletion or VM retirement, and cannot revive a destroyed instance. The bridge exposes separately gated identity tokens for operation-scoped input capture; [decision 078](../docs/decisions/078-object-identity.md) records the ownership contract and hosted validation still required.

1. `tjsString.h` and `tjsConfig.cpp` include the specific Boost UTF conversion header instead of all Boost.Locale. No Boost binary library is required.
2. `tjsInterCodeExec.cpp` calls `krkr_vm_checkpoint` at instruction dispatch for cooperative scheduling and cancellation.
   Stack tracing in debug mode records owned instruction offsets before checkpoints instead of pointers to C++ stack locals. `tjsDebug.cpp/h` preserve native frame order and try-block collapsing without retaining an unwound Asyncify stack address. Deleting-object warnings are inside the frame cleanup boundary; `tjsError.cpp` preserves primary exceptions if debug output observers fail.
3. `tjsObject.cpp` skips user finalizers only during final whole-VM teardown, as reported by `krkr_vm_is_shutting_down`. Explicit script invalidation is unchanged. When a property supplies a callable, the returned variant retains its method and receiver through the call and releases them on exceptions. A null callable reports an invalid type.
4. The three native exception branches in `tjsInterCodeExec.cpp` preserve the primary exception if a console observer throws during diagnostic disassembly. The new console adapter uses native continuations; `Scripts.dump` temporarily collects the unchanged native dump into its own bounded UTF-16 sink without calling log observers during iteration.
5. `tjsScriptBlock.cpp` registers all four operand forms for compound assignment and increment/decrement bytecode export. The reference snapshot's table registered only the base forms, leaving member/property operands unconverted; the loader already handles all four. Hosted conformance compares source and exported execution across 64 operator/operand combinations.
6. Bytecode compilation mode belongs to `tTJSScriptBlock`, so nested compilation from a console observer cannot clear the outer block's mode. Member export metadata in `tjsInterCodeGen.cpp/h` uses a value-owned vector instead of allocations released only on successful export; aborted compilation and ordinary nested evaluation have independent lifetimes. The hosted Scripts fixtures cover successful and failed nested compilation, class constructors/methods/accessors, and loading the output in a fresh VM.
7. Bison syntax errors enter `_yyerror` and failed parses cannot proceed to execution/export. `tjsByteCodeLoader.cpp` accepts the exporter’s `-1` sentinel for unnamed contexts and allocates debug tables with `TJS_malloc`, matching their `TJS_free` cleanup. Native bytecode character offsets remain unchanged; without a serialized source line table, loaded bytecode still reports line 1.

8. Source preparation, lexer/parser work, code generation and bytecode export have cooperative checkpoints. Temporary octet literals and export buffers use scoped ownership, and export writes are chunked. These changes share the existing VM continuation and cancellation control. They do not preempt individual native allocations or library calls. The source compiler in `tjsInterCodeGen.cpp/h` owns pending constants in an indexed deque. It preserves the newest-first 20-slot reuse search and publishes the contiguous VM pool only after the entire copy succeeds.
9. `tjsByteCodeLoader.cpp` runs the project-owned bounded structural validator before materializing a file, uses bounded string construction and reuses native string references. Integer decoding uses unsigned shifts, and VM dispatch guards its instruction pointer before dereferencing it. The transactional loader changes below cover construction ownership; deep call/try resource limits remain under review.
10. `tjsBinarySerializer.cpp/h` validates KBAD values before construction, bounds bytes/counts/depth, cleans up temporary values on errors and checks cooperative cancellation. Negative fix integers are signed; native NUL-terminated strings and nonempty dictionary names remain unchanged. Scripts and startup resource loading reuse this serializer through the native bridge. Details and hosted verification history are recorded in `docs/decisions/034-binary-scripts.md`.

11. Bytecode pools and context buffers have scope ownership; successful linking drops initial construction references, and interrupted linking invalidates the unpublished graph before release. Context registration is delayed until construction succeeds, and removal uses a stored list iterator. The validator bounds expanded names/symbols and rejects orphan or cyclic ownership. Shared string heap growth and compiler buffer replacement preserve old allocations until new allocation succeeds. Optional read-only allocation/context counters and a separate non-release allocator diagnostic support hosted lifecycle verification; see `docs/decisions/036-bytecode-lifetime.md`.

The native adapter supplies `LogoTrace.h` with reference-project tracing disabled, and copies the reference project's no-op spdlog adapter. Runtime/host errors and user logs are carried by the new structured bridge; these adapters are not implementations of the full logging library.

fmt's `format.h` adds its missing `<cstdlib>` include for the bundled Emscripten/libc++ combination. Unused upstream build/test/docs files are omitted where possible. All required headers, parser grammars, generator inputs and regex sources are present locally.

Project-owned sample scripts and `examples/minimal/background.png` were created for this implementation; the image is a deterministic procedural PNG, with no external art or game assets.

The built-in PhaseVocoder uses a TypeScript adaptation of W.Dee and contributors'
KRKR2 2.32stable algorithm under the Kirikiri original license. Fixed source
bytes, hashes and changes are documented in [phase-vocoder/README.md](phase-vocoder/README.md);
the complete license and notice are distributed in `public/licenses/phase-vocoder/`.
The accompanying complex FFT is project-owned and does not copy the NAS real FFT.

The WAVE output conversion in `src/engine/media/wave-output.ts` adapts the
integer and scalar floating-point routines by W.Dee and contributors in
KRKR2 2.32stable. The same Kirikiri original license is distributed with the
audio notices. [Original conversion routines](https://github.com/krkrz/krkr2/blob/dec49af97e174d31059c3ccd7efc700ba3c6b788/kirikiri2/branches/2.32stable/kirikiri2/src/core/sound/WaveIntf.cpp#L104-L286)

Audio decoding also uses npm-pinned `@wasm-audio-decoders/ogg-vorbis` 0.1.20 and
`@wasm-audio-decoders/common` 9.0.7 from
[wasm-audio-decoders](https://github.com/eshaz/wasm-audio-decoders), declared MIT.
Their libogg/libvorbis components use BSD-style licenses; the dependency
`codec-parser` 2.5.0 uses LGPL-3.0-or-later. The lockfile fixes all transitive
versions and integrity hashes. Unmodified notices and the codec-parser source
archive are distributed in `public/licenses/`; rebuilding with `npm ci` and
`npm run build` supports replacing the library. No native audio toolchain is
needed to run or build the application.

`tests/fixtures/audio/` contains project-generated sine waves. Its optional
Python authoring script is independent of the engine and regular test suite.

MP4 video metadata uses npm-pinned `mp4box` 2.4.1 from
[GPAC's MP4Box.js](https://github.com/gpac/mp4box.js/), under BSD-3-Clause.
Its notice is included in `public/licenses/mp4box-2.4.1.txt`. The library parses
container metadata in the session Worker; browser media APIs perform decoding.
The H.264/AAC video fixtures are generated test patterns, not game media.

Legacy movie compatibility uses [FFmpeg 5.1.9](https://ffmpeg.org/releases/ffmpeg-5.1.9.tar.xz)
(LGPL-2.1-or-later) and [OpenH264 2.6.0](https://github.com/cisco/openh264/tree/v2.6.0)
(BSD-2-Clause). Archive sizes and SHA-256 hashes are fixed in
`native/legacy-media/source.json`; `scripts/build-legacy-media.mjs` is the
reproducible build and relinking recipe. No codec source is modified and no
GPL/nonfree components are enabled. The independent single-thread WebAssembly
module runs in a disposable movie Worker, decoding MPEG-1/MP2 or supported AVI
streams and converting them to H.264/AAC MP4 for the existing browser player.
This lossy compatibility conversion does not claim DirectShow pixel or audio
identity. Its distributed notices are
`public/licenses/legacy-media/FFmpeg-LICENSE.txt`,
`public/licenses/legacy-media/OpenH264-LICENSE.txt`, and
`public/licenses/legacy-media/CREDITS.txt`, generated from the pinned sources.

TVP pixel blend arithmetic is adapted in TypeScript from the reference's
`tvpgl.cpp/.h` and `gl/blend_*` sources. W.Dee/contributor and Kenjo notices
are retained in `public/licenses/graphics-notices.txt`. The opt-in native
reference adapter only generates the hashed scalar fixture in
`tests/fixtures/blend-reference.*`; neither it nor the reference graphics
code is linked into the browser application.

The image-processing probe additionally extracts the original CPU box-filter
loop retained in `LayerBitmapIntf.cpp` and links `argb.cpp`. Its metadata records
the minimal ring-buffer/sentinel repairs needed to remove uninitialized reads
from that reference path. The Web implementation uses independent sliding sums;
the probe and extracted C++ code remain outside the shipped application.

The pure TypeScript TLG decoder follows the reference's TLG5/TLG6 algorithms
and SDS container. The same W.Dee/contributor graphics notices apply. Its
optional native probe extracts SaveTLG5/SaveTLG6 only to generate project-owned
pixel fixtures; source hashes, forced filter selection and minimal reference
repairs are recorded in `tests/fixtures/tlg-reference.json`. No native TLG
decoder or encoder is linked into the application.

The image-loading probe calls unmodified TVP scalar key/mask/matte functions;
its hashed fixture is `tests/fixtures/loading-reference.*`. PNG/GIF/BMP samples
are project-owned pixels authored with PyPNG/Pillow by the optional
`scripts/generate-image-fixtures.py`, with tool versions and hashes in
`tests/fixtures/image-reference.json`. Neither Python library is an application
dependency. PNG uses the browser's DecompressionStream; PNG filtering, GIF LZW
and palette retention are implemented in TypeScript from the format rules.

The TypeScript TLG encoders follow the TVP prediction, color-filter and entropy
format rules with their own bounded dictionary search and selection heuristic.
The same graphics notices apply. `tests/probes/image-writing-reference.ts`
extracts unmodified LoadTLG5/6 functions and links TVP kernels only to validate
Web-produced files; its allocator initializes the decoder's extra fetch padding.
PNG output is independently decoded with Pillow. Provenance and output/row hashes
are recorded in `tests/fixtures/image-writing-reference.json`.

Execution-budget changes (`docs/decisions/037-execution-budgets.md`) bound native
function/try/superclass recursion and temporary register/argument payloads.
The variant register pool publishes growth only after allocation succeeds,
restores compacted descriptors by element index, and clears exiting frames.
Call argument preparation owns its buffers and validates expansion counts.
Array expansion rejects null objects and copies only the available range.
Cancellation uses the existing silent-unwind path while ordinary TJS errors
remain catchable. Hosted verification is required for these changes.
