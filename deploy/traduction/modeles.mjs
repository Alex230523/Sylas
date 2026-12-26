/**
 * Les modèles que Firefox installe pour ses propres traductions (Mozilla, licence MPL-2.0), avec les empreintes que Mozilla
 * publie pour chaque fichier décompressé. Ils passent tous par l'anglais : le néerlandais vers le français en utilise deux.
 *
 * Registre : https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json
 * Empreintes : https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records
 */
export const SOURCE = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models";

const VOCAB_NL = "c09588ca5662b230ed65bd39a07f58d9f7dd21c3a19e4aeb1bff39bf3b297c56";
const VOCAB_FR = "783abf3abe075afdf8d85d233994bef2c3a064e935ab1bed946820aff6ac002a";
const VOCAB_DE = "69f730becafa48e3bb2c244eab66456877c08959a02f2bd5519b5a3088b62f9c";

export const MODELES = {
  nlen: {
    dossier: "nl-en/retrain_hr_JbTCb42HREGvK8d6aOCjFQ",
    model: "ff987741ff15a5d94fff16cbef28f2b0a85a6e9547d982fad60ac09d16d11270",
    lex: "811ac8f9dcbd12706e2d73a7057a7bbe6b9f0607d15170ffe9439977e8229b41",
    vocab: VOCAB_NL,
  },
  enfr: {
    dossier: "en-fr/retrain_hr_NLIxDbE1TBGyOTI-zwZagw",
    model: "6322e296d4fecfe395a8d5723da4ec37ecbe6d7613bb1dfcf4b28e2a47498b68",
    lex: "2585ed98d3af0bc949865aedeb390493d591f56870814376e73e4144c41ed059",
    vocab: VOCAB_FR,
  },
  deen: {
    dossier: "de-en/retrain_hr2_WZOW24i4QJmIib61LeHfwg",
    model: "3e6f7c2c2425d10824797270b382bee718ff34af2cab9308841c82ca46dc6f20",
    lex: "113b98460468360cca68c042e1cddf49c4e1931cbb975ed04349c9a3bd607010",
    vocab: VOCAB_DE,
  },
  fren: {
    dossier: "fr-en/retrain_hr_EFgIftH_RrCyzl5gjemVNg",
    model: "15f997bc0d13808b0b0fbd0786e684a3c8a52adcd8071844b76123fdacbf2b90",
    lex: "87c6752ea908f5f0347c10ac0cf7d80d9c2f4f20c81c90168f3e8230b56d4440",
    vocab: VOCAB_FR,
  },
  ennl: {
    dossier: "en-nl/retrain_hr_fix_names_fR8XhBiBQniIbi4I_ebJ2Q",
    model: "7e8402da61972dc2fdcf7147c7f1e12f7916a6d9349514ee7a731288357575a9",
    lex: "bb4922718f8ca6d746ad090c0a88110a664dc050ee3f311bce33698b4e1679e9",
    vocab: VOCAB_NL,
  },
  ende: {
    dossier: "en-de/retrain_hr_fix_names_SCgGhxUPQ2WAECHLRtzrMg",
    model: "8df29d9494d19f47fd5d97c6a73474c6f657e9f81c1a607c431d02befdf3810f",
    lex: "7ed39f1cffbd68a27ddf05bbfe068de2060f1d7e69f1a20e27ae923551dd7393",
    vocab: VOCAB_DE,
  },
};

export const nomDe = {
  model: (p) => `model.${p}.intgemm.alphas.bin`,
  lex: (p) => `lex.50.50.${p}.s2t.bin`,
  vocab: (p) => `vocab.${p}.spm`,
};

/** Les sens proposés, et le ou les modèles que chacun enchaîne. */
export const SENS = {
  "nl-fr": ["nlen", "enfr"],
  "en-fr": ["enfr"],
  "de-fr": ["deen", "enfr"],
  "fr-nl": ["fren", "ennl"],
  "fr-en": ["fren"],
  "fr-de": ["fren", "ende"],
};
