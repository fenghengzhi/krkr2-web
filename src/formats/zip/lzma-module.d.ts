declare module '*zip-lzma.mjs' {
  interface LzmaModule {
    readonly HEAPU8: Uint8Array
    _zip_lz_open(property: number, dictionary: number, size: number, requireEnd: number): number
    _zip_xz_open(size: number): number
    _zip_ppmd_open(order: number, memoryMiB: number, restore: number, size: number): number
    _zip_lz_input(decoder: number): number
    _zip_lz_output(decoder: number): number
    _zip_lz_remaining(decoder: number): number
    _zip_lz_produced(decoder: number): number
    _zip_lz_step(decoder: number, added: number, lastInput: number): number
    _zip_lz_close(decoder: number): void
  }
  export default function createZipLzma(): Promise<LzmaModule>
}
