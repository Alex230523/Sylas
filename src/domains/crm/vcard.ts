import { createHash } from "node:crypto";

/**
 * vCard (RFC 2426, version 3.0 d'iCloud ; lit aussi la 4.0), sans dépendance.
 * Fichier pur.
 *
 * Principe, le même que pour l'agenda (ADR 0014, ADR 0023) : SYLAS garde la
 * fiche telle qu'iCloud l'a donnée et ne réécrit QUE les propriétés qu'il
 * gère — nom (N, FN), organisation (ORG), fonction (TITLE), adresses mail
 * (EMAIL), téléphones (TEL), anniversaire (BDAY) et note (NOTE). Tout le
 * reste (photo, adresses postales, réseaux sociaux, libellés d'Apple,
 * propriétés inconnues) revient à iCloud octet pour octet.
 *
 * Une adresse ou un numéro inchangé garde sa ligne d'origine (et donc son
 * libellé Apple, ex. `item1.X-ABLabel:Club`) ; seules les valeurs ajoutées,
 * retirées ou relibellées sont réécrites.
 */

export type LabeledValue = { label: string | null; value: string };

export type Birthday = { month: number; day: number; year: number | null };

/**
 * Adresse postale (ADR, V7 C9). Le libellé suit ceux des mails : « perso » (domicile), « travail », « autre » ou
 * un libellé libre. Le pays reste tel qu'écrit dans la fiche ; son code (ISO) vient d'Apple (X-ABADR) quand il
 * est là. Aucune coordonnée : SYLAS ne géocode pas le carnet.
 */
export type PostalAddress = {
  label: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  countryCode: string | null;
};

/** Ce que SYLAS lit d'une fiche. */
export type ContactFields = {
  uid: string | null;
  /** Nom affiché (FN), ou reconstitué à partir de N. */
  displayName: string;
  givenName: string | null;
  familyName: string | null;
  organization: string | null;
  jobTitle: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  birthday: Birthday | null;
  notes: string | null;
  addresses: PostalAddress[];
  /** Fiche « groupe » d'iCloud (X-ADDRESSBOOKSERVER-KIND:group) : ignorée par le CRM. */
  isGroup: boolean;
};

/** Ce que SYLAS peut changer. Un champ absent reste tel quel. */
export type ContactPatch = Partial<
  Pick<ContactFields, "givenName" | "familyName" | "organization" | "jobTitle" | "emails" | "phones" | "birthday" | "notes" | "addresses">
>;

type Line = {
  group: string | null;
  /** Nom de la propriété, en majuscules (pour les comparaisons). */
  name: string;
  /** Nom tel qu'écrit dans la fiche (« X-ABLabel ») : une ligne inchangée revient à l'identique. */
  rawName?: string;
  /** Paramètres bruts, avec leur « ; » initial (« ;TYPE=HOME;TYPE=pref »), ou chaîne vide. */
  params: string;
  /** Valeur brute (encore échappée). */
  value: string;
};

// ── Lecture ───────────────────────────────────────────────────────────────

/** Déplie les lignes (RFC 6350 § 3.2) : une ligne qui commence par une espace ou une tabulation continue la précédente. */
function unfold(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    if ((raw.startsWith(" ") || raw.startsWith("\t")) && out.length) out[out.length - 1] += raw.slice(1);
    else if (raw.length) out.push(raw);
  }
  return out;
}

/** Découpe une ligne « groupe.NOM;param=valeur:valeur » (les guillemets protègent « ; » et « : »). */
function parseLine(raw: string): Line | null {
  let quoted = false;
  let colon = -1;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') quoted = !quoted;
    else if (c === ":" && !quoted) {
      colon = i;
      break;
    }
  }
  if (colon <= 0) return null;
  const head = raw.slice(0, colon);
  const semicolon = head.indexOf(";");
  const nameWithGroup = semicolon === -1 ? head : head.slice(0, semicolon);
  const params = semicolon === -1 ? "" : head.slice(semicolon);
  const dot = nameWithGroup.lastIndexOf(".");
  const group = dot > 0 ? nameWithGroup.slice(0, dot) : null;
  const rawName = dot > 0 ? nameWithGroup.slice(dot + 1) : nameWithGroup;
  const name = rawName.toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(name)) return null;
  return { group, name, rawName, params, value: raw.slice(colon + 1) };
}

function serializeLine(line: Line): string {
  return `${line.group ? `${line.group}.` : ""}${line.rawName ?? line.name}${line.params}:${line.value}`;
}

/** Paramètres d'une ligne : nom en majuscules → valeurs (TYPE=HOME,WORK et TYPE=HOME;TYPE=WORK reviennent au même). */
function paramValues(params: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (const c of params) {
    if (c === '"') quoted = !quoted;
    if (c === ";" && !quoted) {
      if (current) parts.push(current);
      current = "";
    } else current += c;
  }
  if (current) parts.push(current);
  for (const part of parts) {
    const eq = part.indexOf("=");
    // vCard 2.1 : « TEL;CELL:… » = TYPE implicite.
    const key = (eq === -1 ? "TYPE" : part.slice(0, eq)).toUpperCase();
    const raw = eq === -1 ? part : part.slice(eq + 1);
    const values = raw
      .split(",")
      .map((v) => v.replace(/^"|"$/g, "").trim())
      .filter(Boolean);
    out.set(key, [...(out.get(key) ?? []), ...values]);
  }
  return out;
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\\,;nN:])/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

/** Découpe une valeur structurée (N, ORG) sur les « ; » non échappés. */
function splitStructured(value: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === "\\" && i + 1 < value.length) {
      current += c + value[i + 1];
      i++;
    } else if (c === ";") {
      parts.push(current);
      current = "";
    } else current += c;
  }
  parts.push(current);
  return parts.map(unescapeText);
}

const clean = (value: string | null | undefined): string | null => {
  const v = value?.trim();
  return v ? v : null;
};

/** Libellés lisibles des types d'iCloud. */
const EMAIL_LABELS: Record<string, string> = { HOME: "perso", WORK: "travail", OTHER: "autre" };
const PHONE_LABELS: Record<string, string> = {
  IPHONE: "iPhone",
  CELL: "mobile",
  MAIN: "principal",
  HOME: "domicile",
  WORK: "travail",
  FAX: "fax",
  PAGER: "bipeur",
  OTHER: "autre",
};
const PHONE_PRIORITY = ["IPHONE", "FAX", "PAGER", "CELL", "MAIN", "WORK", "HOME", "OTHER"];

/** Libellé Apple (« _$!<Other>!$_ » ou texte libre) → libellé SYLAS. */
function appleLabel(value: string): string | null {
  const standard = /^_\$!<(.+)>!\$_$/.exec(value);
  if (!standard) return clean(unescapeText(value));
  const key = standard[1]!.toUpperCase();
  return { HOME: "perso", WORK: "travail", OTHER: "autre", MOBILE: "mobile", MAIN: "principal", HOMEPAGE: "site" }[key] ?? standard[1]!;
}

function lineLabel(line: Line, lines: Line[], kind: "email" | "phone" | "address"): string | null {
  if (line.group) {
    const custom = lines.find((l) => l.group === line.group && l.name === "X-ABLABEL");
    if (custom) return appleLabel(custom.value);
  }
  const types = (paramValues(line.params).get("TYPE") ?? []).flatMap((t) => t.toUpperCase().split(","));
  if (kind === "email" || kind === "address") {
    for (const t of types) if (EMAIL_LABELS[t]) return EMAIL_LABELS[t]!;
    return null;
  }
  for (const t of PHONE_PRIORITY) {
    if (!types.includes(t)) continue;
    if (t === "FAX") return types.includes("WORK") ? "fax travail" : types.includes("HOME") ? "fax domicile" : "fax";
    return PHONE_LABELS[t]!;
  }
  return null;
}

/** Anniversaire : « 1990-05-17 », « 19900517 », « --05-17 », « --0517 », Apple sans année (X-APPLE-OMIT-YEAR). */
export function parseBirthday(value: string, params = ""): Birthday | null {
  const v = value.trim();
  const omitYear = paramValues(params).get("X-APPLE-OMIT-YEAR")?.[0];
  let m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(v);
  let year: number | null = null;
  let month: number;
  let day: number;
  if (m) {
    year = Number(m[1]);
    month = Number(m[2]);
    day = Number(m[3]);
    if (omitYear && Number(omitYear) === year) year = null;
  } else {
    m = /^--(\d{2})-?(\d{2})/.exec(v);
    if (!m) return null;
    month = Number(m[1]);
    day = Number(m[2]);
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (year !== null && (year < 1850 || year > 2200)) year = null;
  return { month, day, year };
}

/** Une ligne ADR (boîte postale ; complément ; rue ; ville ; région ; code postal ; pays) et son libellé. */
function addressOf(line: Line, lines: Line[]): PostalAddress | null {
  const [box, extended, street, city, region, postalCode, country] = splitStructured(line.value).map((v) => v.replace(/\r?\n/g, ", "));
  const streetLine = [clean(box), clean(extended), clean(street)].filter(Boolean).join(", ") || null;
  const code = line.group
    ? lines
        .find((l) => l.group === line.group && l.name === "X-ABADR")
        ?.value.trim()
        .toUpperCase()
    : undefined;
  const address: PostalAddress = {
    label: lineLabel(line, lines, "address"),
    street: streetLine,
    postalCode: clean(postalCode),
    city: clean(city),
    region: clean(region),
    country: clean(country),
    countryCode: code && /^[A-Z]{2}$/.test(code) ? code : null,
  };
  return address.street || address.city || address.postalCode || address.country ? address : null;
}

/** Deux adresses identiques (casse et espaces mis à part), libellé compris. */
export function sameAddress(a: PostalAddress, b: PostalAddress): boolean {
  const key = (x: PostalAddress) =>
    [x.label, x.street, x.postalCode, x.city, x.region, x.country]
      .map((v) => (v ?? "").trim().replace(/\s+/g, " ").toLowerCase())
      .join("|");
  return key(a) === key(b);
}

export function parseVCard(text: string): ContactFields {
  const lines = unfold(text)
    .map(parseLine)
    .filter((l): l is Line => l !== null);
  if (!lines.some((l) => l.name === "BEGIN" && l.value.toUpperCase() === "VCARD")) throw new Error("ce n'est pas une vCard");
  const first = (name: string) => lines.find((l) => l.name === name);
  const n = first("N") ? splitStructured(first("N")!.value) : [];
  const org = first("ORG") ? splitStructured(first("ORG")!.value) : [];
  const fn = first("FN") ? clean(unescapeText(first("FN")!.value)) : null;
  const givenName = clean(n[1]);
  const familyName = clean(n[0]);
  const organization = clean(org[0]);
  const emails = lines
    .filter((l) => l.name === "EMAIL")
    .map((l) => ({ label: lineLabel(l, lines, "email"), value: unescapeText(l.value).trim() }))
    .filter((e) => e.value.includes("@"));
  const phones = lines
    .filter((l) => l.name === "TEL")
    .map((l) => ({ label: lineLabel(l, lines, "phone"), value: unescapeText(l.value).replace(/^tel:/i, "").trim() }))
    .filter((p) => p.value.length > 0);
  const addresses = lines
    .filter((l) => l.name === "ADR")
    .map((l) => addressOf(l, lines))
    .filter((a): a is PostalAddress => a !== null);
  const bday = first("BDAY");
  const kind = (first("X-ADDRESSBOOKSERVER-KIND") ?? first("KIND"))?.value.trim().toLowerCase();
  const displayName =
    fn ?? ([givenName, familyName].filter(Boolean).join(" ") || organization || emails[0]?.value || phones[0]?.value || "Sans nom");
  return {
    uid: first("UID") ? clean(unescapeText(first("UID")!.value)) : null,
    displayName,
    givenName,
    familyName,
    organization,
    jobTitle: first("TITLE") ? clean(unescapeText(first("TITLE")!.value)) : null,
    emails,
    phones,
    birthday: bday ? parseBirthday(bday.value, bday.params) : null,
    notes: first("NOTE") ? clean(unescapeText(first("NOTE")!.value)) : null,
    addresses,
    isGroup: kind === "group",
  };
}

/** Les octets d'une photo contenue dans la vCard (3.0 en base64, 4.0 en « data: ») ; null pour une simple adresse. */
export function inlinePhoto(text: string): Buffer | null {
  if (!/^(?:[^:\r\n]*\.)?PHOTO[;:]/im.test(text)) return null;
  const line = unfold(text)
    .map(parseLine)
    .find((l) => l?.name === "PHOTO");
  if (!line) return null;
  const data = /^data:[^,]*;base64,(.*)$/is.exec(line.value.trim());
  const encoded = data ? data[1]! : /;ENCODING=(b|base64)\b/i.test(line.params) ? line.value : null;
  const clean64 = encoded?.replace(/\s+/g, "") ?? "";
  return clean64 && /^[a-z0-9+/]+=*$/i.test(clean64) ? Buffer.from(clean64, "base64") : null;
}

// ── Écriture ──────────────────────────────────────────────────────────────

/** Coupe une ligne à 75 octets (RFC 6350 § 3.2), sans casser un caractère UTF-8. */
function fold(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, "utf8");
    const limit = out.length ? 74 : 75;
    if (bytes + size > limit) {
      out.push(current);
      current = char;
      bytes = size;
    } else {
      current += char;
      bytes += size;
    }
  }
  out.push(current);
  return out.join("\r\n ");
}

function displayNameOf(given: string | null, family: string | null, organization: string | null, fallback: string): string {
  return [given, family].filter(Boolean).join(" ") || organization || fallback;
}

function birthdayLine(birthday: Birthday): Line {
  const mm = String(birthday.month).padStart(2, "0");
  const dd = String(birthday.day).padStart(2, "0");
  // Année inconnue : la convention d'Apple (année 1604 marquée « à omettre »), comprise par l'iPhone et le Mac.
  if (birthday.year === null) return { group: null, name: "BDAY", params: ";X-APPLE-OMIT-YEAR=1604", value: `1604-${mm}-${dd}` };
  return { group: null, name: "BDAY", params: ";VALUE=date", value: `${birthday.year}-${mm}-${dd}` };
}

const EMAIL_TYPES: Record<string, string> = { perso: "HOME", travail: "WORK", autre: "OTHER" };
const PHONE_TYPES: Record<string, string[]> = {
  iphone: ["IPHONE", "CELL", "VOICE"],
  mobile: ["CELL", "VOICE"],
  principal: ["MAIN"],
  domicile: ["HOME", "VOICE"],
  travail: ["WORK", "VOICE"],
  fax: ["FAX"],
  "fax travail": ["WORK", "FAX"],
  "fax domicile": ["HOME", "FAX"],
  bipeur: ["PAGER"],
  autre: ["OTHER", "VOICE"],
};

/**
 * Lignes d'une adresse ou d'un numéro. Un libellé standard devient un TYPE ;
 * un libellé libre (« Club ») suit la convention d'Apple : un groupe et sa
 * ligne X-ABLabel.
 */
function valueLines(kind: "email" | "phone", entry: LabeledValue, nextGroup: () => string): Line[] {
  const label = entry.label?.trim() ?? null;
  const key = label?.toLowerCase() ?? null;
  const name = kind === "email" ? "EMAIL" : "TEL";
  const value = kind === "email" ? escapeText(entry.value.trim()) : escapeText(entry.value.trim());
  const base = kind === "email" ? ["INTERNET"] : [];
  const standard = key === null ? [] : kind === "email" ? (EMAIL_TYPES[key] ? [EMAIL_TYPES[key]] : null) : (PHONE_TYPES[key] ?? null);
  if (standard !== null) {
    const types = [...base, ...standard];
    return [{ group: null, name, params: types.map((t) => `;TYPE=${t}`).join(""), value }];
  }
  const group = nextGroup();
  return [
    { group, name, params: base.map((t) => `;TYPE=${t}`).join(""), value },
    { group, name: "X-ABLABEL", params: "", value: escapeText(label!) },
  ];
}

/**
 * Lignes d'une adresse : TYPE=HOME ou WORK pour « perso » et « travail », sinon le groupe Apple et son libellé.
 * Le code pays d'Apple (X-ABADR) suit l'adresse quand il est connu.
 */
function addressLines(entry: PostalAddress, nextGroup: () => string): Line[] {
  const value = ["", "", entry.street ?? "", entry.city ?? "", entry.region ?? "", entry.postalCode ?? "", entry.country ?? ""]
    .map(escapeText)
    .join(";");
  const key = entry.label?.trim().toLowerCase() ?? null;
  const standard = key === null ? [] : EMAIL_TYPES[key] ? [EMAIL_TYPES[key]] : null;
  if (standard !== null && !entry.countryCode)
    return [{ group: null, name: "ADR", params: standard.map((t) => `;TYPE=${t}`).join(""), value }];
  const group = nextGroup();
  const out: Line[] = [{ group, name: "ADR", params: (standard ?? []).map((t) => `;TYPE=${t}`).join(""), value }];
  if (standard === null) out.push({ group, name: "X-ABLABEL", params: "", value: escapeText(entry.label!.trim()) });
  if (entry.countryCode) out.push({ group, name: "X-ABADR", params: "", value: entry.countryCode.toLowerCase() });
  return out;
}

/** Comme `applyList` : les adresses inchangées gardent leurs lignes d'origine, les autres sont réécrites. */
function applyAddresses(lines: Line[], wanted: PostalAddress[], nextGroup: () => string): Line[] {
  const current = lines.filter((l) => l.name === "ADR");
  const kept = new Set<Line>();
  const toWrite: PostalAddress[] = [];
  for (const entry of wanted) {
    const match = current.find((l) => {
      if (kept.has(l)) return false;
      const parsed = addressOf(l, lines);
      return parsed !== null && sameAddress(parsed, entry);
    });
    if (match) kept.add(match);
    else toWrite.push(entry);
  }
  const removedGroups = new Set(current.filter((l) => !kept.has(l) && l.group).map((l) => l.group!));
  const out = lines.filter((l) => (l.name !== "ADR" || kept.has(l)) && !(l.group && removedGroups.has(l.group) && l.name !== "ADR"));
  return insertBeforeEnd(
    out,
    toWrite.flatMap((entry) => addressLines(entry, nextGroup)),
    "ADR",
  );
}

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const phoneKey = (v: string) => v.replace(/[^\d+]/g, "");
const sameLabel = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/**
 * Applique une liste d'adresses ou de numéros : garde les lignes des valeurs
 * inchangées (libellé compris), retire celles qui ont disparu, écrit les nouvelles.
 */
function applyList(lines: Line[], kind: "email" | "phone", wanted: LabeledValue[], nextGroup: () => string): Line[] {
  const name = kind === "email" ? "EMAIL" : "TEL";
  const same = kind === "email" ? sameEmail : (a: string, b: string) => phoneKey(a) === phoneKey(b);
  const current = lines.filter((l) => l.name === name);
  const kept = new Set<Line>();
  const toWrite: LabeledValue[] = [];
  for (const entry of wanted) {
    const match = current.find(
      (l) =>
        !kept.has(l) && same(unescapeText(l.value).replace(/^tel:/i, ""), entry.value) && sameLabel(lineLabel(l, lines, kind), entry.label),
    );
    if (match) kept.add(match);
    else toWrite.push(entry);
  }
  const removedGroups = new Set(current.filter((l) => !kept.has(l) && l.group).map((l) => l.group!));
  let out = lines.filter((l) => l.name !== name || kept.has(l));
  // Un libellé Apple dont plus aucune ligne n'utilise le groupe disparaît aussi.
  out = out.filter(
    (l) =>
      !(
        l.name === "X-ABLABEL" &&
        l.group &&
        removedGroups.has(l.group) &&
        !out.some((o) => o !== l && o.group === l.group && o.name !== "X-ABLABEL")
      ),
  );
  const added = toWrite.flatMap((entry) => valueLines(kind, entry, nextGroup));
  return insertBeforeEnd(out, added, name);
}

/** Insère des lignes après la dernière ligne du même nom, sinon avant END:VCARD. */
function insertBeforeEnd(lines: Line[], added: Line[], afterName: string): Line[] {
  if (!added.length) return lines;
  let index = -1;
  lines.forEach((l, i) => {
    if (l.name === afterName || (l.group && added.some((a) => a.group === l.group))) index = i;
  });
  if (index === -1) index = lines.findIndex((l) => l.name === "END") - 1;
  if (index < -1) index = lines.length - 1;
  return [...lines.slice(0, index + 1), ...added, ...lines.slice(index + 1)];
}

function replaceSingle(lines: Line[], name: string, next: Line | null): Line[] {
  const index = lines.findIndex((l) => l.name === name);
  const without = lines.filter((l) => l.name !== name);
  if (!next) return without;
  if (index === -1) return insertBeforeEnd(without, [next], "FN");
  return [...without.slice(0, index), next, ...without.slice(index)];
}

function groupAllocator(lines: Line[]): () => string {
  let n = Math.max(0, ...lines.map((l) => Number(/^item(\d+)$/i.exec(l.group ?? "")?.[1] ?? 0)));
  return () => `item${++n}`;
}

function revLine(now: Date): Line {
  return { group: null, name: "REV", params: "", value: now.toISOString().replace(/\.\d{3}Z$/, "Z") };
}

function toText(lines: Line[]): string {
  return `${lines.map((l) => fold(serializeLine(l))).join("\r\n")}\r\n`;
}

/**
 * Modifie une fiche reçue d'iCloud : seules les propriétés présentes dans
 * `patch` changent ; FN suit le nom ; REV est mis à l'heure.
 */
export function patchVCard(original: string, patch: ContactPatch, now = new Date()): string {
  let lines = unfold(original)
    .map(parseLine)
    .filter((l): l is Line => l !== null);
  const before = parseVCard(original);
  const nextGroup = groupAllocator(lines);

  if (patch.givenName !== undefined || patch.familyName !== undefined || patch.organization !== undefined) {
    const given = patch.givenName === undefined ? before.givenName : clean(patch.givenName);
    const family = patch.familyName === undefined ? before.familyName : clean(patch.familyName);
    const organization = patch.organization === undefined ? before.organization : clean(patch.organization);
    if (patch.givenName !== undefined || patch.familyName !== undefined) {
      const old = lines.find((l) => l.name === "N");
      const rest = old ? splitStructured(old.value).slice(2) : [];
      const components = [family ?? "", given ?? "", ...(rest.length ? rest : ["", "", ""])].slice(0, 5);
      lines = replaceSingle(lines, "N", {
        group: old?.group ?? null,
        name: "N",
        params: old?.params ?? "",
        value: components.map(escapeText).join(";"),
      });
    }
    if (patch.organization !== undefined) {
      const old = lines.find((l) => l.name === "ORG");
      const departments = old ? splitStructured(old.value).slice(1) : [];
      lines = replaceSingle(
        lines,
        "ORG",
        organization
          ? {
              group: old?.group ?? null,
              name: "ORG",
              params: old?.params ?? "",
              value: [organization, ...departments].map(escapeText).join(";"),
            }
          : null,
      );
    }
    const fn = displayNameOf(given, family, organization, before.displayName);
    const oldFn = lines.find((l) => l.name === "FN");
    lines = replaceSingle(lines, "FN", { group: oldFn?.group ?? null, name: "FN", params: oldFn?.params ?? "", value: escapeText(fn) });
  }
  if (patch.jobTitle !== undefined) {
    const value = clean(patch.jobTitle);
    lines = replaceSingle(lines, "TITLE", value ? { group: null, name: "TITLE", params: "", value: escapeText(value) } : null);
  }
  if (patch.emails !== undefined) lines = applyList(lines, "email", patch.emails, nextGroup);
  if (patch.phones !== undefined) lines = applyList(lines, "phone", patch.phones, nextGroup);
  if (patch.addresses !== undefined) lines = applyAddresses(lines, patch.addresses, nextGroup);
  if (patch.birthday !== undefined) lines = replaceSingle(lines, "BDAY", patch.birthday ? birthdayLine(patch.birthday) : null);
  if (patch.notes !== undefined) {
    const value = clean(patch.notes);
    lines = replaceSingle(lines, "NOTE", value ? { group: null, name: "NOTE", params: "", value: escapeText(value) } : null);
  }
  if (lines.some((l) => l.name === "REV")) lines = replaceSingle(lines, "REV", revLine(now));
  return toText(lines);
}

/** Nouvelle fiche, au format d'iCloud (vCard 3.0). */
export function buildVCard(uid: string, fields: ContactPatch, now = new Date()): string {
  const given = clean(fields.givenName);
  const family = clean(fields.familyName);
  const organization = clean(fields.organization);
  const lines: Line[] = [
    { group: null, name: "BEGIN", params: "", value: "VCARD" },
    { group: null, name: "VERSION", params: "", value: "3.0" },
    { group: null, name: "PRODID", params: "", value: "-//SYLAS//CRM//FR" },
    { group: null, name: "N", params: "", value: [family ?? "", given ?? "", "", "", ""].map(escapeText).join(";") },
    { group: null, name: "FN", params: "", value: escapeText(displayNameOf(given, family, organization, "Sans nom")) },
  ];
  if (organization) lines.push({ group: null, name: "ORG", params: "", value: `${escapeText(organization)};` });
  if (clean(fields.jobTitle)) lines.push({ group: null, name: "TITLE", params: "", value: escapeText(clean(fields.jobTitle)!) });
  let group = 0;
  const nextGroup = () => `item${++group}`;
  for (const email of fields.emails ?? []) lines.push(...valueLines("email", email, nextGroup));
  for (const phone of fields.phones ?? []) lines.push(...valueLines("phone", phone, nextGroup));
  for (const address of fields.addresses ?? []) lines.push(...addressLines(address, nextGroup));
  if (fields.birthday) lines.push(birthdayLine(fields.birthday));
  if (clean(fields.notes)) lines.push({ group: null, name: "NOTE", params: "", value: escapeText(clean(fields.notes)!) });
  lines.push({ group: null, name: "UID", params: "", value: escapeText(uid) });
  lines.push(revLine(now));
  lines.push({ group: null, name: "END", params: "", value: "VCARD" });
  return toText(lines);
}

/**
 * Empreinte de ce que SYLAS gère dans une fiche : deux fiches qui ne
 * diffèrent que par le reste (REV, photo…) ont la même. Sert à reconnaître
 * une écriture déjà passée dont la réponse s'est perdue.
 */
export function contactFingerprint(vcard: string): string {
  const f = parseVCard(vcard);
  const sorted = (list: LabeledValue[], key: (v: string) => string) =>
    list.map((e) => `${(e.label ?? "").toLowerCase()}|${key(e.value)}`).sort();
  return createHash("sha256")
    .update(
      JSON.stringify([
        f.uid,
        f.givenName,
        f.familyName,
        f.organization,
        f.jobTitle,
        sorted(f.emails, (v) => v.trim().toLowerCase()),
        sorted(f.phones, phoneKey),
        f.birthday,
        f.notes,
        // Ajoutées en V7 C9 : rien n'est stocké de cette empreinte, elle se recalcule des deux côtés.
        f.addresses.map((a) => [a.label, a.street, a.postalCode, a.city, a.region, a.country].join("|").toLowerCase()).sort(),
      ]),
    )
    .digest("hex");
}

/** Nom de fichier d'une nouvelle fiche dans le carnet (UID sans caractère réservé). */
export function vcardFileName(uid: string): string {
  return `${uid.replace(/[^A-Za-z0-9-]/g, "-")}.vcf`;
}
