import { privateContentLabels } from "../mail/compose-checks";

/**
 * Ce que l'assistant de rédaction ne touche jamais (Communication V7, M10) — fichier pur.
 *
 * Adresses, liens, codes, montants, nombres et dates : une correction locale qui chevauche l'un d'eux est écartée,
 * et une proposition de l'IA qui en perd un est signalée avant d'être appliquée. Un passage qui semble contenir une
 * donnée privée ou de santé ne part chez aucune IA : la saisie et les corrections locales restent possibles.
 */
export type Span = { start: number; end: number };

const PROTECTED: RegExp[] = [
  /\bhttps?:\/\/[^\s<>"']+/giu,
  /\bwww\.[^\s<>"']+/giu,
  /\bmailto:[^\s<>"']+/giu,
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/giu,
  // Tout mot qui porte un chiffre : montant, date, heure, référence, code, numéro de téléphone.
  /[\p{L}€$£]*\d[\p{L}\p{N}€$£%:.,/'’+-]*/gu,
  // Un mot en capitales avec chiffres ou de plus de cinq lettres est probablement un code ou un sigle à garder.
  /\b[\p{Lu}\d]{6,}\b/gu,
  /@[\p{L}\p{N}_.-]+/gu,
];

/** Les segments protégés d'un texte, triés et fusionnés. */
export function protectedSpans(text: string): Span[] {
  const spans: Span[] = [];
  for (const re of PROTECTED) for (const m of text.matchAll(re)) spans.push({ start: m.index, end: m.index + m[0].length });
  spans.sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const s of spans) {
    const last = out.at(-1);
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

export const overlaps = (a: Span, spans: readonly Span[]) => spans.some((s) => a.start < s.end && s.start < a.end);

// ── Données sensibles ───────────────────────────────────────────────────────────────────────────

const HEALTH =
  /\b(diagnosti\w*|ordonnance|m[ée]dicament\w*|traitement m[ée]dical|maladie\w*|sympt[oô]me\w*|m[ée]decin\w*|h[oô]pital|hospitalis\w*|glyc[ée]mie|tension art[ée]rielle|th[ée]rapie|psychiatr\w*|psycholog\w*|kin[ée]|grossesse|prescription\w*|medication|diagnosis|disease|symptom\w*|hospital|therapy|pregnan\w*|ziekte|ziekenhuis|medicijn\w*|huisarts|diagnose|zwanger\w*)\b/iu;

/** Pourquoi ce passage ne part pas chez une IA (donnée privée ou de santé) ; `null` s'il peut partir. */
export function sensitiveReason(text: string): string | null {
  const found = privateContentLabels(text);
  if (found.length) return `Ce passage semble contenir ${found.join(", ")} : il ne part chez aucune IA.`;
  if (HEALTH.test(text)) return "Ce passage semble parler de santé : il ne part chez aucune IA.";
  return null;
}

// ── Ce qu'une proposition de l'IA ne doit pas changer ───────────────────────────────────────────

const ELEMENTS: { label: string; pattern: RegExp }[] = [
  { label: "lien", pattern: /\bhttps?:\/\/[^\s<>"']+|\bwww\.[^\s<>"']+/giu },
  { label: "adresse", pattern: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/giu },
  { label: "nombre", pattern: /\d+(?:[.,:/h]\d+)*/gu },
];

const SENTENCE_START = /(^|[.!?…]\s+|\n\s*)$/u;

/** Les noms propres probables : un mot capitalisé qui n'ouvre pas une phrase. */
function properNames(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?<![\p{L}'’-])[\p{Lu}][\p{Ll}'’-]+/gu)) {
    if (SENTENCE_START.test(text.slice(0, m.index))) continue;
    out.add(m[0]);
  }
  return out;
}

/** Tutoiement ou vouvoiement d'un texte français ; `null` s'il n'y a ni l'un ni l'autre. */
export function address(text: string): "tu" | "vous" | null {
  const tu = (text.match(/\b(tu|toi|ton|ta|tes|te)\b|\bt['’](?=\p{L})/giu) ?? []).length;
  const vous = (text.match(/\b(vous|votre|vos)\b/giu) ?? []).length;
  if (tu === vous) return null;
  return tu > vous ? "tu" : "vous";
}

/** Ce qu'une réécriture a perdu ou changé de protégé : liens, adresses, nombres, noms, tutoiement. */
export function protectedChanges(before: string, after: string): string[] {
  const out: string[] = [];
  for (const { label, pattern } of ELEMENTS) {
    const kept = new Set(after.match(pattern) ?? []);
    for (const value of new Set(before.match(pattern) ?? [])) if (!kept.has(value)) out.push(`${label} « ${value} » changé ou retiré`);
  }
  for (const name of properNames(before)) if (!after.includes(name)) out.push(`nom « ${name} » changé ou retiré`);
  const was = address(before);
  const now = address(after);
  if (was && now && was !== now)
    out.push(was === "tu" ? "le tutoiement est devenu un vouvoiement" : "le vouvoiement est devenu un tutoiement");
  return out;
}

// ── Une proposition de l'IA, en texte simple ────────────────────────────────────────────────────

/**
 * Un modèle qui glisse du HTML ou du Markdown dans un champ texte : on retire les balises jusqu'à ce qu'il n'en
 * reste plus (« <scr<b>ipt> » ne se recompose pas), plutôt que de les insérer telles quelles. Le texte reste de
 * toute façon du texte : l'éditeur et les rendus l'échappent.
 */
export function plainProposal(raw: string): string {
  let text = raw.replace(/\r\n/g, "\n");
  for (let previous = ""; previous !== text;) {
    previous = text;
    text = text.replace(/<\/?[a-z][^<>]*>/gi, "");
  }
  return text.replace(/\*\*(.+?)\*\*/g, "$1").trimEnd();
}
