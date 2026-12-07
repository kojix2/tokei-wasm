import {readFile, writeFile} from 'node:fs/promises';

const pkg = new URL('../packages/wasm/pkg/', import.meta.url);
const jsPath = new URL('tokei_wasm.js', pkg);
const typesPath = new URL('tokei_wasm.d.ts', pkg);
const [js, types] = await Promise.all([readFile(jsPath, 'utf8'), readFile(typesPath, 'utf8')]);

// Keep wasm-bindgen's imports and Rust exports. The app fetches the engine
// itself and needs only one asynchronous initializer for the resulting bytes.
const runtimeEnd = js.indexOf('\nlet wasmModule, wasmInstance, wasm;');
const typeHeaderEnd = types.indexOf('export type InitInput');
const initOutputStart = types.indexOf('export interface InitOutput {');
const initOutputEnd = types.indexOf('\n}', initOutputStart);
if ([runtimeEnd, typeHeaderEnd, initOutputStart, initOutputEnd].some(index => index < 0)) throw Error('Unexpected wasm-bindgen output.');

const runtime = js.slice(0, runtimeEnd)
  .replace(/cachedDataViewMemory0\.buffer\.detached === true \|\| \(cachedDataViewMemory0\.buffer\.detached === undefined && cachedDataViewMemory0\.buffer !== wasm\.memory\.buffer\)/,
    'cachedDataViewMemory0.buffer !== wasm.memory.buffer')
  .replace(/let cachedTextDecoder = new TextDecoder\([^\n]+\);[\s\S]*?\n}\n(?=\nconst cachedTextEncoder)/,
    `const cachedTextDecoder = new TextDecoder('utf-8', {ignoreBOM: true});\nfunction decodeText(bytes) {\n    return cachedTextDecoder.decode(bytes);\n}\n`)
  .replace(/\nif \(!\('encodeInto' in cachedTextEncoder\)\) \{[\s\S]*?\n}\n/, '');

await Promise.all([
  writeFile(jsPath, `${runtime}
let wasm, initialization;

export default async function init(bytes) {
    initialization ??= WebAssembly.instantiate(bytes, __wbg_get_imports()).then(({instance}) => {
        wasm = instance.exports;
        wasm.__wbindgen_start();
        return wasm;
    }).catch(error => {
        initialization = undefined;
        throw error;
    });
    return initialization;
}
`),
  writeFile(typesPath, `${types.slice(0, typeHeaderEnd)}${types.slice(initOutputStart, initOutputEnd + 2)}

export default function init(bytes: BufferSource): Promise<InitOutput>;
`),
]);
