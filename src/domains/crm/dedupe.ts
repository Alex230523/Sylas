import { matchName } from "./format";
import type { Birthday, LabeledValue, PostalAddress } from "./vcard";

/**
 * Plan unique 35 : reconnaître deux fiches qui désignent sans doute la même personne, et préparer leur
 * fusion — sans base (règles pures, partagées par le cœur et l'interface).
 *
 * Indices : même adresse mail une fois normalisée, même numéro une fois mis au format international,
 * noms proches. Un numéro seul ne suffit pas : deux personnes d'un même foyer partagent souvent le fixe,
 * l'indice le dit (« numéro partagé ») au lieu de pousser à fusionner.
 */

export type DedupePerson = {
  id: string;
  displayName: string;
  givenName: string | null;
  familyName: string | null;
  organization: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  birthday: Birthday | null;
};

export type DuplicateHint =
  | { kind: "email"; value: string }
  | { kind: "phone"; value: string }
  | { kind: "name"; score: number }
  | { kind: "shared_phone"; value: string }
  | { kind: "birthday_same" }
  | { kind: "birthday_differs" };

export type DuplicatePair = { a: string; b: string; hints: DuplicateHint[]; strength: "strong" | "check" };

/** Pays par défaut d'un numéro écrit sans indicatif : la Belgique. */
export const DEFAULT_COUNTRY_CODE = "32";

/**
 * Une adresse mail réduite à ce qui la désigne : minuscules, sans « +étiquette », et pour Gmail sans
 * points (Gmail les ignore). « Jean.Dupont+club@gmail.com » = « jeandupont@gmail.com ».
 */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) return null;
  let local = email.slice(0, at).split("+")[0]!;
  let domain = email.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replaceAll(".", "");
  return local ? `${local}@${domain}` : null;
}

/**
 * Un numéro au format international (« +32470123456 ») : « 0470 12 34 56 », « 0032 470… » et
 * « +32 (0)470… » donnent le même. Sans indicatif, le pays par défaut. Null si trop court pour être sûr.
 */
export function normalizePhone(raw: string, countryCode = DEFAULT_COUNTRY_CODE): string | null {
  const trimmed = raw.trim();
  // « +32 (0)470 » : le zéro entre parenthèses n'est pas composé depuis l'étranger.
  const cleaned = trimmed.replace(/\(0\)/g, "");
  const digits = cleaned.replace(/\D/g, "");
  let international: string;
  if (cleaned.startsWith("+")) international = digits;
  else if (digits.startsWith("00")) international = digits.slice(2);
  else if (digits.startsWith("0")) international = countryCode + digits.slice(1);
  else international = countryCode + digits;
  return international.length >= 9 && international.length <= 15 ? `+${international}` : null;
}

/** Les mots d'un nom, sans accents ni ponctuation, triés : « Dupont, Jean » = « jean dupont ». */
export function nameTokens(name: string): string[] {
  return matchName(name)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((t) => t.length > 0)
    .sort();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}

/** Ressemblance de deux noms, de 0 à 1 (1 : les mêmes mots, dans n'importe quel ordre). */
export function nameSimilarity(a: string, b: string): number {
  const x = nameTokens(a).join(" ");
  const y = nameTokens(b).join(" ");
  if (!x || !y) return 0;
  return Math.round((1 - levenshtein(x, y) / Math.max(x.length, y.length)) * 100) / 100;
}

/** Au-delà, deux noms sont « proches » ; en dessous, un numéro commun est plutôt celui d'un foyer. */
export const CLOSE_NAME = 0.85;

const sameBirthday = (a: Birthday, b: Birthday) =>
  a.month === b.month && a.day === b.day && (a.year === null || b.year === null || a.year === b.year);

function pairKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

/**
 * Les paires à examiner. Les comparaisons se limitent aux fiches qui partagent une adresse, un numéro ou
 * le début d'un mot du nom : un carnet de quelques milliers de fiches reste rapide.
 */
export function duplicatePairs(people: readonly DedupePerson[], countryCode = DEFAULT_COUNTRY_CODE): DuplicatePair[] {
  const byId = new Map(people.map((p) => [p.id, p]));
  const emailsOf = new Map<string, Set<string>>();
  const phonesOf = new Map<string, Set<string>>();
  const buckets = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, id: string) => map.set(key, (map.get(key) ?? new Set()).add(id));
  const norm = new Map<string, { emails: Set<string>; phones: Set<string> }>();
  for (const p of people) {
    const emails = new Set(p.emails.map((e) => normalizeEmail(e.value)).filter((e): e is string => e !== null));
    const phones = new Set(p.phones.map((t) => normalizePhone(t.value, countryCode)).filter((t): t is string => t !== null));
    norm.set(p.id, { emails, phones });
    for (const e of emails) add(emailsOf, e, p.id);
    for (const t of phones) add(phonesOf, t, p.id);
    for (const token of nameTokens(p.displayName)) if (token.length >= 3) add(buckets, token.slice(0, 3), p.id);
  }
  const candidates = new Set<string>();
  for (const map of [emailsOf, phonesOf, buckets])
    for (const ids of map.values()) {
      if (ids.size < 2 || ids.size > 200) continue;
      const list = [...ids];
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) candidates.add(pairKey(list[i]!, list[j]!).join("|"));
    }
  const pairs: DuplicatePair[] = [];
  for (const key of candidates) {
    const [ida, idb] = key.split("|") as [string, string];
    const a = byId.get(ida)!;
    const b = byId.get(idb)!;
    const na = norm.get(ida)!;
    const nb = norm.get(idb)!;
    const hints: DuplicateHint[] = [];
    const sharedEmails = [...na.emails].filter((e) => nb.emails.has(e));
    const sharedPhones = [...na.phones].filter((t) => nb.phones.has(t));
    const score = nameSimilarity(a.displayName, b.displayName);
    for (const e of sharedEmails) hints.push({ kind: "email", value: e });
    const closeName = score >= CLOSE_NAME;
    for (const t of sharedPhones)
      hints.push(closeName || sharedEmails.length ? { kind: "phone", value: t } : { kind: "shared_phone", value: t });
    if (closeName) hints.push({ kind: "name", score });
    if (a.birthday && b.birthday)
      hints.push(sameBirthday(a.birthday, b.birthday) ? { kind: "birthday_same" } : { kind: "birthday_differs" });
    const strongSignal =
      sharedEmails.length > 0 || (sharedPhones.length > 0 && closeName) || (score >= 0.95 && hints.some((h) => h.kind === "birthday_same"));
    const anySignal = sharedEmails.length > 0 || sharedPhones.length > 0 || closeName;
    if (!anySignal) continue;
    const contradicted = hints.some((h) => h.kind === "birthday_differs");
    pairs.push({ a: ida, b: idb, hints, strength: strongSignal && !contradicted ? "strong" : "check" });
  }
  return pairs.sort((x, y) => (x.strength === y.strength ? 0 : x.strength === "strong" ? -1 : 1));
}

// ── Comparatif et fusion ─────────────────────────────────────────────────

export type MergeSide = "keep" | "drop";

/** Ce qu'on garde d'une fiche pour la fusionner (les champs que la fusion connaît). */
export type MergeableFields = {
  givenName: string | null;
  familyName: string | null;
  organization: string | null;
  jobTitle: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  /** Absent des fusions enregistrées avant le 2 janvier 2027 : elles ne touchaient pas aux adresses postales. */
  addresses?: PostalAddress[];
  birthday: Birthday | null;
  notes: string | null;
  tags: string[];
  important: boolean;
  keepInTouchDays: number | null;
  giftIdeas: string | null;
  customFields: { label: string; value: string }[];
  linkedinUrl: string | null;
  contextId: string | null;
};

/** Les champs où l'une des deux valeurs l'emporte : Alex choisit quand elles diffèrent. */
export const CHOICE_FIELDS = ["givenName", "familyName", "organization", "jobTitle", "birthday", "linkedinUrl", "contextId"] as const;
export type ChoiceField = (typeof CHOICE_FIELDS)[number];
/** Les textes longs : gardés, l'un, l'autre, ou les deux l'un sous l'autre. */
export const TEXT_FIELDS = ["notes", "giftIdeas"] as const;
export type TextField = (typeof TEXT_FIELDS)[number];
/** Les champs qu'Alex peut aussi réécrire lui-même quand les deux fiches ne sont pas d'accord. */
export const CUSTOM_FIELDS = ["givenName", "familyName", "organization", "jobTitle"] as const;
export type CustomField = (typeof CUSTOM_FIELDS)[number];

export type MergeChoices = Partial<Record<ChoiceField, MergeSide>> &
  Partial<Record<TextField, MergeSide | "both">> & { custom?: Partial<Record<CustomField, string>> };

/** Deux adresses postales sont la même quand rue, code postal et ville se lisent pareil. */
export function addressKey(a: PostalAddress): string {
  return [a.street, a.postalCode, a.city, a.countryCode ?? a.country].map((v) => matchName(v ?? "")).join("|");
}

export const FIELD_LABELS: Record<
  ChoiceField | TextField | "emails" | "phones" | "tags" | "customFields" | "important" | "keepInTouchDays" | "addresses",
  string
> = {
  givenName: "Prénom",
  familyName: "Nom",
  organization: "Organisation",
  jobTitle: "Fonction",
  birthday: "Anniversaire",
  linkedinUrl: "LinkedIn",
  contextId: "Casquette",
  notes: "Notes",
  giftIdeas: "Idées cadeaux",
  emails: "Adresses mail",
  phones: "Téléphones",
  tags: "Étiquettes et cercles",
  customFields: "Champs libres",
  important: "Importante",
  keepInTouchDays: "Prendre des nouvelles",
  addresses: "Adresses postales",
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const blank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/** Les champs qui diffèrent vraiment (une valeur vide d'un côté n'est pas un désaccord : on garde l'autre). */
export function conflictingFields(keep: MergeableFields, drop: MergeableFields): (ChoiceField | TextField)[] {
  return [...CHOICE_FIELDS, ...TEXT_FIELDS].filter((f) => !blank(keep[f]) && !blank(drop[f]) && !same(keep[f], drop[f]));
}

function unionBy<T>(first: readonly T[], second: readonly T[], key: (v: T) => string | null): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const v of [...first, ...second]) {
    const k = key(v) ?? JSON.stringify(v);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

/**
 * La fiche fusionnée. Un champ vide d'un côté prend la valeur de l'autre ; un désaccord suit le choix
 * d'Alex (la fiche gardée par défaut) ; les listes s'additionnent sans doublon (adresses et numéros
 * comparés une fois normalisés) ; rien de ce qui n'existe que d'un côté n'est perdu.
 */
export function mergeFields(
  keep: MergeableFields,
  drop: MergeableFields,
  choices: MergeChoices = {},
  countryCode = DEFAULT_COUNTRY_CODE,
): MergeableFields {
  const pick = <F extends ChoiceField>(f: F): MergeableFields[F] => {
    if (blank(keep[f])) return drop[f];
    if (blank(drop[f])) return keep[f];
    return choices[f] === "drop" ? drop[f] : keep[f];
  };
  const text = (f: TextField): string | null => {
    const k = keep[f]?.trim() || null;
    const d = drop[f]?.trim() || null;
    if (!k || !d || k === d) return k ?? d;
    const choice = choices[f] ?? "both";
    return choice === "keep" ? k : choice === "drop" ? d : `${k}\n\n${d}`;
  };
  const written = (f: CustomField) => choices.custom?.[f]?.trim() || pick(f);
  return {
    givenName: written("givenName"),
    familyName: written("familyName"),
    organization: written("organization"),
    jobTitle: written("jobTitle"),
    birthday: pick("birthday"),
    linkedinUrl: pick("linkedinUrl"),
    contextId: pick("contextId"),
    notes: text("notes"),
    giftIdeas: text("giftIdeas"),
    emails: unionBy(keep.emails, drop.emails, (e) => normalizeEmail(e.value)),
    phones: unionBy(keep.phones, drop.phones, (t) => normalizePhone(t.value, countryCode)),
    // Jusqu'au 2 janvier 2027, l'adresse de la fiche écartée se perdait.
    addresses: unionBy(keep.addresses ?? [], drop.addresses ?? [], addressKey).slice(0, 20),
    tags: [...new Set([...keep.tags, ...drop.tags])],
    customFields: unionBy(keep.customFields, drop.customFields, (c) => c.label.trim().toLowerCase()),
    important: keep.important || drop.important,
    keepInTouchDays:
      keep.keepInTouchDays === null
        ? drop.keepInTouchDays
        : drop.keepInTouchDays === null
          ? keep.keepInTouchDays
          : Math.min(keep.keepInTouchDays, drop.keepInTouchDays),
  };
}

/**
 * Deux états d'une fiche sont-ils les mêmes pour Alex ? Adresses et numéros comparés normalisés, sans
 * leurs libellés ni leur ordre : un aller-retour par iCloud ne compte pas comme un changement.
 */
export function sameFields(a: MergeableFields, b: MergeableFields, countryCode = DEFAULT_COUNTRY_CODE): boolean {
  const set = (values: (string | null)[]) => JSON.stringify([...new Set(values.filter((v) => v !== null))].sort());
  const text = (v: string | null) => v?.trim() || null;
  return (
    (["givenName", "familyName", "organization", "jobTitle", "notes", "giftIdeas", "linkedinUrl", "contextId"] as const).every(
      (f) => text(a[f]) === text(b[f]),
    ) &&
    // jsonb range les clés à sa façon : on compare les valeurs, pas le texte.
    a.birthday?.month === b.birthday?.month &&
    a.birthday?.day === b.birthday?.day &&
    (a.birthday?.year ?? null) === (b.birthday?.year ?? null) &&
    set(a.emails.map((e) => normalizeEmail(e.value))) === set(b.emails.map((e) => normalizeEmail(e.value))) &&
    set(a.phones.map((t) => normalizePhone(t.value, countryCode))) === set(b.phones.map((t) => normalizePhone(t.value, countryCode))) &&
    (a.addresses === undefined || b.addresses === undefined || set(a.addresses.map(addressKey)) === set(b.addresses.map(addressKey))) &&
    set(a.tags) === set(b.tags) &&
    a.important === b.important &&
    a.keepInTouchDays === b.keepInTouchDays
  );
}
