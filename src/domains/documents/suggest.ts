import { addDays, isLocalDate } from "../../lib/time";
import type { Category } from "./format";

/**
 * Ce que SYLAS propose au dépôt d'un document, d'après le **nom du fichier** seulement : la catégorie, un
 * titre, la date du document et, pour une garantie, une échéance. Le fichier n'est ni ouvert ni envoyé :
 * tout se calcule dans le navigateur, avant le dépôt. Ce n'est qu'une proposition, qu'Alex applique ou non.
 */
export type FileSuggestion = {
  category: Category | null;
  title: string | null;
  documentDate: string | null;
  expiresOn: string | null;
  /** Pourquoi cette échéance : à relire avant d'appliquer. */
  expiryNote: string | null;
};

const plain = (text: string) =>
  text
    .toLowerCase()
    .replaceAll("œ", "oe")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Débuts de mots, sans accents. L'ordre compte : une « facture de garantie » est d'abord une garantie. */
const WORDS: [Category, string[]][] = [
  [
    "identite",
    [
      "passeport",
      "passport",
      "carte d identite",
      "carte identite",
      "cni",
      "eid",
      "permis de conduire",
      "permis",
      "titre de sejour",
      "acte de naissance",
      "livret de famille",
    ],
  ],
  [
    "sante",
    [
      "ordonnance",
      "prescription",
      "prise de sang",
      "analyse",
      "radio",
      "irm",
      "scanner medical",
      "vaccin",
      "certificat medical",
      "compte rendu medical",
      "mutuelle remboursement",
      "dossier medical",
      "bilan sanguin",
    ],
  ],
  ["garantie", ["garantie", "warranty"]],
  ["facture", ["facture", "invoice", "recu", "ticket", "note de frais", "receipt", "quittance"]],
  ["contrat", ["contrat", "contract", "bail", "convention", "police", "conditions generales", "avenant", "devis signe"]],
  [
    "administratif",
    [
      "attestation",
      "certificat",
      "avertissement extrait",
      "impot",
      "fiche de paie",
      "fiche de salaire",
      "composition de menage",
      "statuts",
      "proces verbal",
      "pv",
      "subside",
      "decompte",
    ],
  ],
];

function categoryOf(name: string): Category | null {
  const text = ` ${name}`;
  let best: { category: Category; length: number } | null = null;
  for (const [category, words] of WORDS) {
    for (const word of words) {
      // Le mot le plus long l'emporte : « certificat medical » (santé) sur « certificat » (administratif).
      if (text.includes(` ${word}`) && (!best || word.length > best.length)) best = { category, length: word.length };
    }
  }
  return best?.category ?? null;
}

/** Une date dans le nom : 2026-12-24, 20261224, 24-12-2026, 24.12.2026 ou 24_12_26. Rend la date et ce qu'il faut retirer du titre. */
function dateIn(raw: string): { date: string; match: string } | null {
  const candidates: { date: string; match: string }[] = [];
  for (const m of raw.matchAll(/(?<!\d)(20\d{2})[-_. ]?(\d{2})[-_. ]?(\d{2})(?!\d)/g)) {
    candidates.push({ date: `${m[1]}-${m[2]}-${m[3]}`, match: m[0] });
  }
  for (const m of raw.matchAll(/(?<!\d)(\d{2})[-_. ](\d{2})[-_. ](20\d{2}|\d{2})(?!\d)/g)) {
    candidates.push({ date: `${m[3]!.length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}`, match: m[0] });
  }
  return candidates.find((c) => isLocalDate(c.date)) ?? null;
}

/** Durée de la garantie légale en Belgique, en jours (deux ans) : un point de départ, à vérifier sur le document. */
const LEGAL_WARRANTY_DAYS = 730;

export function suggestFromFileName(fileName: string, today: string): FileSuggestion {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, "");
  const found = dateIn(base);
  // Une date dans le futur n'est pas la date d'un document reçu (c'est plutôt une échéance) : on ne la propose pas.
  const documentDate = found && found.date <= today ? found.date : null;
  const words = (found ? base.replace(found.match, " ") : base)
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const category = categoryOf(plain(words));
  // Un nom d'appareil photo ou de scanner (IMG_1234, Scan 0001) ne fait pas un titre.
  const meaningful = /[a-zà-ÿ]{3,}/i.test(words) && !/^(img|image|scan|scanner|document|doc|photo|pxl|dsc)\s*\d*$/i.test(words);
  const title = meaningful ? words.charAt(0).toUpperCase() + words.slice(1) : null;
  const warranty = category === "garantie" && documentDate;
  return {
    category,
    title: title && title.length <= 200 ? title : null,
    documentDate,
    expiresOn: warranty ? addDays(documentDate, LEGAL_WARRANTY_DAYS) : null,
    expiryNote: warranty ? "deux ans après la date, la garantie légale : à vérifier sur le document" : null,
  };
}

/** Rien à proposer : le bloc ne s'affiche pas. */
export function isEmptySuggestion(s: FileSuggestion): boolean {
  return !s.category && !s.title && !s.documentDate && !s.expiresOn;
}
