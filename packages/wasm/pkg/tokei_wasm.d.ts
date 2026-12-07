/* tslint:disable */
/* eslint-disable */

/**
 * Parse file contents using unmodified upstream `tokei` parsing logic.
 * Return `null` for an unrecognized filename, without guessing a language.
 */
export function count_file(path: string, bytes: Uint8Array | number[]): any;

export function detect_language(path: string): string | undefined;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly count_file: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly detect_language: (a: number, b: number) => [number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export default function init(bytes: BufferSource): Promise<InitOutput>;
