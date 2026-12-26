/**
 * Un sens de traduction (`nl-fr`, `fr-nl`…), dans son propre processus. Bergamot, le moteur de Firefox, est publié pour un
 * navigateur : ici, sa colle s'exécute dans un contexte vide, avec les fonctions de calcul que le module apporte lui-même.
 *
 * Un processus par sens, parce que le moteur s'arrête net quand trop de modèles s'y succèdent, et parce qu'un processus fini
 * rend toute sa mémoire (jusqu'à 660 Mo pour deux modèles).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { nomDe, SENS } from "./modeles.mjs";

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
/** Le calcul matriciel : Firefox en fournit un plus rapide, le module en contient un qui marche partout. */
const CALCUL = {
  int8_prepare_a: "int8PrepareAFallback",
  int8_prepare_b: "int8PrepareBFallback",
  int8_prepare_b_from_transposed: "int8PrepareBFromTransposedFallback",
  int8_prepare_b_from_quantized_transposed: "int8PrepareBFromQuantizedTransposedFallback",
  int8_prepare_bias: "int8PrepareBiasFallback",
  int8_multiply_and_add_bias: "int8MultiplyAndAddBiasFallback",
  int8_select_columns_of_b: "int8SelectColumnsOfBFallback",
};

function charger() {
  const paquet = dirname(createRequire(import.meta.url).resolve("@browsermt/bergamot-translator/package.json"));
  const wasm = readFileSync(join(paquet, "worker/bergamot-translator-worker.wasm"));
  const colle = readFileSync(join(paquet, "worker/bergamot-translator-worker.js"), "utf8");
  return new Promise((pret, echec) => {
    const Module = {
      // Le moteur peut recopier un bout de texte dans ses messages : rien ne va dans les journaux.
      print() {},
      printErr() {},
      onAbort: () => process.exit(3),
      instantiateWasm(info, recevoir) {
        const wasm_gemm = Object.fromEntries(Object.entries(CALCUL).map(([nom, repli]) => [nom, (...a) => Module.asm[repli](...a)]));
        WebAssembly.instantiate(wasm, { ...info, wasm_gemm }).then(({ instance }) => recevoir(instance), echec);
        return {};
      },
      onRuntimeInitialized: () => pret(Module),
    };
    const monde = {
      Module,
      console: { log() {}, warn() {}, error() {} },
      performance,
      TextDecoder,
      TextEncoder,
      WebAssembly,
      setTimeout,
      clearTimeout,
      URL,
      crypto,
      self: { location: { href: "file:///moteur.js" } },
      importScripts() {},
    };
    monde.globalThis = monde;
    vm.runInNewContext(colle, vm.createContext(monde));
  });
}

const sens = process.argv[2];
const racine = process.env.TRADUCTION_MODELES ?? "/modeles";
const M = await charger();
const memoire = (octets, alignement) => {
  const m = new M.AlignedMemory(octets.length, alignement);
  m.getByteArrayView().set(octets);
  return m;
};
const modeles = SENS[sens].map((paire) => {
  const lire = (genre) => readFileSync(join(racine, paire, nomDe[genre](paire)));
  const vocabulaires = new M.AlignedMemoryList();
  vocabulaires.push_back(memoire(lire("vocab"), 64));
  return new M.TranslationModel(CONFIG, memoire(lire("model"), 256), memoire(lire("lex"), 64), vocabulaires, null);
});
const service = new M.BlockingService({ cacheSize: 0 });

function traduire(textes) {
  const entree = new M.VectorString();
  const options = new M.VectorResponseOptions();
  for (const texte of textes) {
    entree.push_back(texte);
    options.push_back({ qualityScores: false, alignment: false, html: false });
  }
  const sortie =
    modeles.length === 2
      ? service.translateViaPivoting(modeles[0], modeles[1], entree, options)
      : service.translate(modeles[0], entree, options);
  const resultat = textes.map((_, i) => sortie.get(i).getTranslatedText());
  for (const objet of [entree, options, sortie]) objet.delete();
  return resultat;
}

process.on("message", (textes) => process.send(traduire(textes)));
process.on("disconnect", () => process.exit(0));
process.send("pret");
