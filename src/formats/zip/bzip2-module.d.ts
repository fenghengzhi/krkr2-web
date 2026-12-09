declare module '*zip-bzip2.mjs' {
  interface Bzip2Module {
    readonly HEAPU8: Uint8Array
    _zip_bz_open(): number
    _zip_bz_input(decoder: number): number
    _zip_bz_output(decoder: number): number
    _zip_bz_remaining(decoder: number): number
    _zip_bz_produced(decoder: number): number
    _zip_bz_step(decoder: number, added: number): number
    _zip_bz_next(decoder: number): number
    _zip_bz_close(decoder: number): void
  }
  export default function createZipBzip2(): Promise<Bzip2Module>
}
