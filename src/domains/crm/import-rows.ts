import { z } from "zod";
import { matchName } from "./format";
import { IMPORT_FIELDS, type ImportField, type Mapping } from "./import-fields";
import type { ImportTable, TableRow } from "./import-file";
import { normalizeEmail, normalizePhone } from "./dedupe";
import { normalizeLinkedinUrl } from "./linkedin";
import { parseBirthday, parseVCard, type Birthday, type LabeledValue, type PostalAddress } from "./vcard";

/**
 * Du fichier aux contacts : reconnaître les colonnes (français, anglais, néerlandais, exports de Google et d'Outlook), puis
 * lire chaque ligne. Pur, sans base. Une valeur illisible est laissée de côté et dite, jamais devinée.
 */
export type Draft = {
  givenName: string | null;
  familyName: string | null;
  organization: string | null;
  jobTitle: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  addresses: PostalAddress[];
  birthday: Birthday | null;
  notes: string | null;
  tags: string[];
  linkedinUrl: string | null;
};
export type DraftRow = { line: number; draft: Draft; problems: string[]; /** La carte d'origine, pour sa photo. */ card?: string };

const headerKey = (header: string) =>
  matchName(header)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const RULES: [ImportField, RegExp][] = [
  ["linkedin", /linkedin/],
  ["email", /\b(e ?mails?|mails?|courriels?|mel)\b/],
  ["phone", /\b(tel|telephones?|phones?|mobiles?|gsm|portables?|telefoon(nummer)?|cell|fax|numeros?)\b/],
  ["birthday", /anniversaire|naissance|birthday|date of birth|verjaardag|geboorte/],
  ["givenName", /^(prenoms?|first name|given name|voornaam)$/],
  ["familyName", /^(nom|nom de famille|last name|family name|surname|achternaam|familienaam)$/],
  ["fullName", /^(nom complet|nom affiche|full name|name|display name|naam|contact|personne|prenom (et )?nom|nom (et )?prenom)$/],
  [
    "organization",
    /^(organi[sz]ations?( name)?|organisations?|organisatie|societe|entreprise|company( name)?|employeur|club|association|bedrijf)$/,
  ],
  ["jobTitle", /^(fonction|poste|titre|metier|job title|title|organi[sz]ation title|role|functie)$/],
  ["postalCode", /code postal|^cp$|\bzip\b|postal code|postcode/],
  ["city", /^(home |business |address 1 )?(ville|localite|commune|city|stad|gemeente|woonplaats)$/],
  ["country", /^(home |business |address 1 )?(pays|country( region)?|land)$/],
  ["street", /^(rue|adresse|adresse postale|rue et numero|address|straat|adres|(home |business |address 1 )?street)$/],
  ["tags", /^(etiquettes?|tags?|labels?|groupes?|categories?|group membership)$/],
  ["notes", /^(notes?|remarques?|commentaires?|opmerkingen)$/],
];
/** Colonnes qui accompagnent une valeur sans en être une (« E-mail 1 - Label », « E-mail Display Name »). */
const COMPANION = /\b(label|type|display name|yomi|phonetic)\b/;

export function fieldOfHeader(header: string): ImportField | null {
  const key = headerKey(header);
  if (!key || (COMPANION.test(key) && !/^(labels?|display name)$/.test(key))) return null;
  return RULES.find(([, rule]) => rule.test(key))?.[0] ?? null;
}

const looksLikeData = (cell: string) => /@/.test(cell) || /^[+\d][\d\s()./-]{7,}$/.test(cell);

/** La ligne des titres (parmi les dix premières) et le champ de chaque colonne ; des colonnes sans titre se devinent aux adresses mail. */
export function guessMapping(rows: readonly TableRow[]): { header: number; titles: string[]; mapping: Mapping } {
  const width = rows.reduce((n, r) => Math.max(n, r.cells.length), 0);
  const known = (r: TableRow) => new Set(r.cells.map(fieldOfHeader).filter(Boolean)).size;
  let header = -1;
  rows.slice(0, 10).forEach((r, i) => {
    if (!r.cells.some(looksLikeData) && known(r) > (header < 0 ? 0 : known(rows[header]!))) header = i;
  });
  // Rien de reconnu : une première ligne sans adresse ni numéro porte sans doute des titres à elle.
  if (header < 0 && rows.length > 1 && !rows[0]!.cells.some(looksLikeData) && rows.slice(1).some((r) => r.cells.some(looksLikeData)))
    header = 0;
  const titles = Array.from({ length: width }, (_, i) => (header >= 0 && rows[header]!.cells[i]) || `Colonne ${i + 1}`);
  const mapping: Mapping = titles.map((t) => (header >= 0 ? fieldOfHeader(t) : null));
  const body = rows.slice(header + 1);
  mapping.forEach((field, i) => {
    if (field) return;
    const filled = body.map((r) => r.cells[i] ?? "").filter(Boolean);
    if (filled.length && filled.filter((v) => z.email().safeParse(v).success).length / filled.length >= 0.6) mapping[i] = "email";
  });
  // « Nom » tout seul dit souvent « Jean Dupont » ; à côté d'un « Prénom », c'est le nom de famille.
  if (!mapping.includes("givenName") && !mapping.includes("fullName")) {
    const only = mapping.indexOf("familyName");
    if (only >= 0) mapping[only] = "fullName";
  }
  return { header, titles, mapping };
}

/** « Dupont, Jean » ou « Jean Dupont » : un seul mot reste un prénom. */
export function splitName(name: string): { givenName: string | null; familyName: string | null } {
  const text = name.replace(/\s+/g, " ").trim();
  const comma = /^([^,]+),\s*([^,]+)$/.exec(text);
  if (comma) return { givenName: comma[2]!.trim(), familyName: comma[1]!.trim() };
  const space = text.indexOf(" ");
  return space < 0 ? { givenName: text || null, familyName: null } : { givenName: text.slice(0, space), familyName: text.slice(space + 1) };
}

const MONTHS = ["jan", "fev", "mar", "avr", "mai", "juin", "juil", "aou", "sep", "oct", "nov", "dec"];
const real = (year: number | null, month: number, day: number): Birthday | null =>
  month >= 1 &&
  month <= 12 &&
  day >= 1 &&
  day <= new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate() &&
  (year === null || (year >= 1850 && year <= 2200))
    ? { month, day, year }
    : null;

/** « 17/05/1990 », « 1990-05-17 », « 17 mai 1990 », « 17/05 », ou le nombre de jours d'Excel. */
export function readBirthday(value: string, date1904 = false): Birthday | null {
  const v = value.trim();
  if (/^\d{4,5}(\.\d+)?$/.test(v)) {
    const days = Math.floor(Number(v)) + (date1904 ? 1462 : 0);
    // Avant mars 1900, Excel compte un 29 février qui n'a pas existé : ces dates-là ne sont pas sûres.
    if (days < 61) return null;
    const date = new Date(Date.UTC(1899, 11, 30) + days * 86_400_000);
    return real(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  if (/^(\d{4}-\d|--)/.test(v)) {
    const iso = parseBirthday(v.replace(/^(\d{4})-(\d)-/, "$1-0$2-").replace(/-(\d)$/, "-0$1"));
    return iso && real(iso.year, iso.month, iso.day);
  }
  const numeric = /^(\d{1,2})[/.\- ](\d{1,2})(?:[/.\- ](\d{4}))?$/.exec(v);
  if (numeric) {
    const [a, b] = [Number(numeric[1]), Number(numeric[2])];
    const year = numeric[3] ? Number(numeric[3]) : null;
    // Jour d'abord, comme en Belgique ; « 05/17 » ne peut être qu'un mois suivi d'un jour.
    return b > 12 && a <= 12 ? real(year, a, b) : real(year, b, a);
  }
  const words = /^(\d{1,2})(?:er)? ([a-z]+)\.?(?: (\d{4}))?$/.exec(matchName(v));
  if (words) {
    const month = MONTHS.findIndex((m) => words[2]!.startsWith(m));
    return month < 0 ? null : real(words[3] ? Number(words[3]) : null, month + 1, Number(words[1]));
  }
  return null;
}

/** Un tableur mange le zéro ou le « + » d'un numéro : « 470123456 », « 32470123456 » les retrouvent. */
export function readPhone(value: string): string | null {
  const v = value.replace(/^tel:/i, "").replace(/\s+/g, " ").trim();
  const text = /^[1-9]\d{7,8}$/.test(v.replace(/[\s./-]/g, "")) ? `0${v}` : /^32\d{8,9}$/.test(v) ? `+${v}` : v;
  return text.length <= 40 && /^[+\d][\d\s().\-/]*$/.test(text) && text.replace(/\D/g, "").length >= 3 ? text : null;
}

/** Le libellé dit par le titre de la colonne : « Mobile Phone », « E-mail travail ». */
function labelOf(header: string, kind: "email" | "phone"): string | null {
  const key = headerKey(header);
  if (kind === "phone" && /\bfax\b/.test(key)) return "fax";
  if (/\b(travail|bureau|work|business|pro|professionnel|werk)\b/.test(key)) return "travail";
  if (kind === "phone" && /\b(mobile|gsm|portable|cell)\b/.test(key)) return "mobile";
  if (/\b(perso|personnel|prive|home|domicile|maison|fixe|thuis)\b/.test(key)) return kind === "email" ? "perso" : "domicile";
  return null;
}

const emptyDraft = (): Draft => ({
  givenName: null,
  familyName: null,
  organization: null,
  jobTitle: null,
  emails: [],
  phones: [],
  addresses: [],
  birthday: null,
  notes: null,
  tags: [],
  linkedinUrl: null,
});

/** Google sépare plusieurs valeurs par « ::: » ; un export de SYLAS par « ; ». */
const several = (value: string, pattern: RegExp) =>
  value
    .split(pattern)
    .map((v) => v.trim())
    .filter(Boolean);

function addEmails(draft: Draft, values: string[], label: string | null, problems: string[]) {
  for (const value of values) {
    const text = value.replace(/^.*<([^>]+)>$/, "$1").trim();
    if (!z.email().max(320).safeParse(text).success) problems.push(`adresse mail illisible : ${value.slice(0, 60)}`);
    else if (!draft.emails.some((e) => normalizeEmail(e.value) === normalizeEmail(text)) && draft.emails.length < 20)
      draft.emails.push({ label, value: text });
  }
}
function addPhones(draft: Draft, values: string[], label: string | null, problems: string[]) {
  for (const value of values) {
    const text = readPhone(value);
    const key = (v: string) => normalizePhone(v) ?? v;
    if (!text) problems.push(`numéro illisible : ${value.slice(0, 60)}`);
    else if (!draft.phones.some((p) => key(p.value) === key(text)) && draft.phones.length < 20) draft.phones.push({ label, value: text });
  }
}

/** Dernier contrôle, commun aux deux sources : des longueurs que la fiche accepte, et de quoi nommer la personne. */
function finish(line: number, draft: Draft, problems: string[], card?: string): DraftRow {
  const cut = (value: string | null, max: number) => value?.replace(/\s+/g, " ").trim().slice(0, max) || null;
  const next: Draft = {
    ...draft,
    givenName: cut(draft.givenName, 200),
    familyName: cut(draft.familyName, 200),
    organization: cut(draft.organization, 200),
    jobTitle: cut(draft.jobTitle, 200),
    notes: draft.notes?.trim().slice(0, 5000) || null,
    tags: [...new Set(draft.tags.map((t) => t.toLowerCase().slice(0, 40).trim()).filter(Boolean))].slice(0, 20),
  };
  if ((draft.notes?.trim().length ?? 0) > 5000) problems.push("note coupée à 5 000 caractères");
  return { line, draft: next, problems, ...(card ? { card } : {}) };
}
export const isUsable = (d: Draft) => Boolean(d.givenName || d.familyName || d.organization || d.emails.length);

export function draftsOfTable(
  table: Pick<ImportTable, "rows" | "date1904">,
  header: number,
  titles: readonly string[],
  mapping: Mapping,
): DraftRow[] {
  return table.rows.slice(header + 1).map(({ line, cells }) => {
    const draft = emptyDraft();
    const problems: string[] = [];
    const place = { street: "", postalCode: "", city: "", country: "" };
    let full = "";
    mapping.forEach((field, i) => {
      const value = cells[i]?.trim();
      if (!field || !value) return;
      switch (field) {
        case "email":
          return addEmails(draft, several(value, /:::|[;,\n]/), labelOf(titles[i]!, "email"), problems);
        case "phone":
          return addPhones(draft, several(value, /:::|[;,\n]/), labelOf(titles[i]!, "phone"), problems);
        case "birthday": {
          const birthday = readBirthday(value, table.date1904);
          if (birthday) draft.birthday ??= birthday;
          else problems.push(`anniversaire illisible : ${value.slice(0, 40)}`);
          return;
        }
        case "tags":
          // « * myContacts » est un groupe technique de Google.
          return void draft.tags.push(...several(value, /:::|[;,\n]/).filter((t) => !t.startsWith("*")));
        case "linkedin": {
          const url = normalizeLinkedinUrl(value);
          if (url) draft.linkedinUrl ??= url;
          else problems.push("profil LinkedIn illisible");
          return;
        }
        case "street":
        case "postalCode":
        case "city":
        case "country":
          place[field] ||= value.replace(/\s*\n\s*/g, ", ");
          return;
        case "fullName":
          full ||= value;
          return;
        case "notes":
          draft.notes = draft.notes ? `${draft.notes}\n${value}` : value;
          return;
        default:
          draft[field] ??= value;
      }
    });
    // Le nom complet ne sert que si les colonnes séparées sont vides : elles sont plus sûres.
    if (full && !draft.givenName && !draft.familyName && matchName(full) !== matchName(draft.organization ?? ""))
      Object.assign(draft, splitName(full));
    if (place.street || place.postalCode || place.city)
      draft.addresses.push({
        label: null,
        street: place.street.slice(0, 300) || null,
        postalCode: place.postalCode.slice(0, 20) || null,
        city: place.city.slice(0, 160) || null,
        region: null,
        country: place.country.slice(0, 160) || null,
        countryCode: null,
      });
    return finish(line, draft, problems);
  });
}

export function draftsOfCards(cards: readonly { line: number; text: string }[]): DraftRow[] {
  return cards.map(({ line, text }) => {
    const fields = parseVCard(text);
    const draft = emptyDraft();
    const problems: string[] = [];
    Object.assign(draft, {
      organization: fields.organization,
      jobTitle: fields.jobTitle,
      birthday: fields.birthday,
      notes: fields.notes,
      ...(fields.givenName ||
      fields.familyName ||
      fields.displayName === fields.organization ||
      /@|^\+?\d|^Sans nom$/.test(fields.displayName)
        ? { givenName: fields.givenName, familyName: fields.familyName }
        : splitName(fields.displayName)),
    });
    for (const e of fields.emails) addEmails(draft, [e.value], e.label?.slice(0, 40) ?? null, problems);
    for (const p of fields.phones) addPhones(draft, [p.value], p.label?.slice(0, 40) ?? null, problems);
    draft.addresses = fields.addresses
      .filter((a) => a.street || a.city || a.postalCode)
      .slice(0, 20)
      .map((a) => ({
        ...a,
        label: a.label?.slice(0, 40) ?? null,
        street: a.street?.slice(0, 300) ?? null,
        postalCode: a.postalCode?.slice(0, 20) ?? null,
        city: a.city?.slice(0, 160) ?? null,
        region: a.region?.slice(0, 160) ?? null,
        country: a.country?.slice(0, 160) ?? null,
      }));
    draft.linkedinUrl = normalizeLinkedinUrl(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9%_-]+/i.exec(text)?.[0] ?? "");
    return finish(line, draft, problems, text);
  });
}

// ── Compléter une fiche existante ────────────────────────────────────────────────────────────

export type Existing = Omit<Draft, "linkedinUrl"> & { linkedinUrl: string | null };
type Patch = Partial<Omit<Draft, "linkedinUrl">>;

/**
 * Ce qu'une ligne ajoute à une fiche : les champs vides, les adresses mail et numéros nouveaux, les étiquettes. Une valeur
 * déjà là n'est jamais remplacée : quand le fichier dit autre chose, `kept` le montre.
 */
export function completion(
  existing: Existing,
  draft: Draft,
): { patch: Patch; linkedinUrl: string | null; added: string[]; kept: string[] } {
  const patch: Patch = {};
  const added: string[] = [];
  const kept: string[] = [];
  const same = (a: unknown, b: unknown) =>
    typeof a === "string" && typeof b === "string" ? matchName(a) === matchName(b) : JSON.stringify(a) === JSON.stringify(b);
  const single = ["givenName", "familyName", "organization", "jobTitle", "birthday", "notes"] as const;
  for (const field of single) {
    const value = draft[field];
    if (!value) continue;
    if (!existing[field]) {
      Object.assign(patch, { [field]: value });
      added.push(IMPORT_FIELDS[field].toLowerCase());
    } else if (!same(existing[field], value)) kept.push(IMPORT_FIELDS[field].toLowerCase());
  }
  const emails = draft.emails.filter((e) => !existing.emails.some((x) => normalizeEmail(x.value) === normalizeEmail(e.value)));
  if (emails.length && existing.emails.length + emails.length <= 20) {
    patch.emails = [...existing.emails, ...emails];
    added.push(...emails.map((e) => e.value));
  }
  const key = (v: string) => normalizePhone(v) ?? v;
  const phones = draft.phones.filter((p) => !existing.phones.some((x) => key(x.value) === key(p.value)));
  if (phones.length && existing.phones.length + phones.length <= 20) {
    patch.phones = [...existing.phones, ...phones];
    added.push(...phones.map((p) => p.value));
  }
  if (draft.addresses.length) {
    if (!existing.addresses.length) {
      patch.addresses = draft.addresses;
      added.push("adresse postale");
    } else if (matchName(existing.addresses[0]!.street ?? "") !== matchName(draft.addresses[0]!.street ?? "")) kept.push("adresse postale");
  }
  const tags = draft.tags.filter((t) => !existing.tags.includes(t));
  if (tags.length && existing.tags.length + tags.length <= 30) {
    patch.tags = [...existing.tags, ...tags];
    added.push(...tags.map((t) => `étiquette ${t}`));
  }
  const linkedinUrl = draft.linkedinUrl && !existing.linkedinUrl ? draft.linkedinUrl : null;
  if (linkedinUrl) added.push("profil LinkedIn");
  return { patch, linkedinUrl, added, kept };
}
