import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
/** Charge le moteur (wasm) sans navigateur ni worker. */
export async function moteur(dossier) {
  const wasm = readFileSync(join(dossier, "bergamot-translator-worker.wasm"));
  const glue = readFileSync(join(dossier, "bergamot-translator-worker.js"), "utf8");
  return new Promise((ok, ko) => {
    const noms = { int8_prepare_a: "int8PrepareAFallback", int8_prepare_b: "int8PrepareBFallback", int8_prepare_b_from_transposed: "int8PrepareBFromTransposedFallback", int8_prepare_b_from_quantized_transposed: "int8PrepareBFromQuantizedTransposedFallback", int8_prepare_bias: "int8PrepareBiasFallback", int8_multiply_and_add_bias: "int8MultiplyAndAddBiasFallback", int8_select_columns_of_b: "int8SelectColumnsOfBFallback" };
    const Module = {
      print() {}, printErr: (m) => console.error(m), onAbort: ko,
      instantiateWasm(info, accept) {
        const gemm = Object.fromEntries(Object.entries(noms).map(([k, n]) => [k, (...a) => Module.asm[n](...a)]));
        WebAssembly.instantiate(wasm, { ...info, wasm_gemm: gemm }).then(({ instance }) => accept(instance), ko);
        return {};
      },
      onRuntimeInitialized: () => ok(Module),
    };
    const g = { Module, console, performance, TextDecoder, TextEncoder, WebAssembly, setTimeout, clearTimeout, URL, crypto, self: { location: { href: "file:///x.js" } }, importScripts() {} };
    g.globalThis = g;
    vm.runInNewContext(glue, vm.createContext(g));
  });
}
const CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
skip-cost: true
cpu-threads: 0
quiet: true
quiet-translation: true
gemm-precision: int8shiftAlphaAll
alignment: soft
`;
export function modele(M, { model, lex, vocab }) {
  const mem = (b, a) => { const m = new M.AlignedMemory(b.length, a); m.getByteArrayView().set(b); return m; };
  const v = new M.AlignedMemoryList(); v.push_back(mem(vocab, 64));
  return new M.TranslationModel(CONFIG, mem(model, 256), mem(lex, 64), v, null);
}
export function traduire(M, service, modeles, textes) {
  const input = new M.VectorString(), options = new M.VectorResponseOptions();
  for (const t of textes) { input.push_back(t); options.push_back({ qualityScores: false, alignment: false, html: false }); }
  const r = modeles.length > 1 ? service.translateViaPivoting(modeles[0], modeles[1], input, options) : service.translate(modeles[0], input, options);
  const out = textes.map((_, i) => r.get(i).getTranslatedText());
  input.delete(); options.delete(); r.delete();
  return out;
}
