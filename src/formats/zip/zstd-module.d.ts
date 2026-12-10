declare module '*zip-zstd.mjs' {
  interface ZstdModule {
    readonly HEAPU8: Uint8Array
    _zip_zstd_open(): number
    _zip_zstd_input(decoder: number): number
    _zip_zstd_output(decoder: number): number
    _zip_zstd_produced(decoder: number): number
    _zip_zstd_remaining(decoder: number): number
    _zip_zstd_step(decoder: number, added: number): number
    _zip_zstd_close(decoder: number): void
  }
  export default function createZipZstd(): Promise<ZstdModule>
}
