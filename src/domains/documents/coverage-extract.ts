/**
 * Lecture d'un contrat de couverture (mutuelle, assurance) SUR PLACE (plan
 * unique 37) : des règles simples sur le texte de chaque page, sans IA ni
 * réseau. Chaque valeur proposée garde la page et la ligne d'où elle vient ;
 * ce qui manque, se contredit ou ne se lit pas est « à vérifier » plutôt que
 * deviné. Fichier pur : il ne touche ni la base ni le fichier.
 */

export type Citation = { page: number; excerpt: string };
export type FieldStatus = "proposed" | "confirmed" | "manual" | "to_check";
export type CheckReason = "absent" | "contradictory" | "illegible";

export type ScalarField = {
  value: string | null;
  status: FieldStatus;
  reason: CheckReason | null;
  citations: Citation[];
  /** Valeurs lues qui se contredisent, chacune avec sa source. */
  candidates: { value: string; citation: Citation }[];
};
export type ListItem = { text: string; citation: Citation | null };
export type ListField = { items: ListItem[]; status: FieldStatus; reason: CheckReason | null };

export const SCALAR_FIELDS = ["insurer", "contractNumber", "periodStart", "periodEnd", "procedure"] as const;
export const LIST_FIELDS = ["guarantees", "exclusions", "proofs", "deadlines"] as const;
export type ScalarFieldName = (typeof SCALAR_FIELDS)[number];
export type ListFieldName = (typeof LIST_FIELDS)[number];
export type FieldName = ScalarFieldName | ListFieldName;
export const FIELD_NAMES = [...SCALAR_FIELDS, ...LIST_FIELDS] as [FieldName, ...FieldName[]];
export const DATE_FIELDS: readonly ScalarFieldName[] = ["periodStart", "periodEnd"];

export type CoverageFields = { [K in ScalarFieldName]: ScalarField } & { [K in ListFieldName]: ListField };

export const FIELD_LABELS: Record<FieldName, string> = {
  insurer: "Organisme",
  contractNumber: "Numéro de contrat",
  periodStart: "Début de la couverture",
  periodEnd: "Fin de la couverture",
  guarantees: "Garanties",
  exclusions: "Exclusions",
  proofs: "Justificatifs",
  procedure: "Procédure",
  deadlines: "Délais",
};
export const REASON_LABELS: Record<CheckReason, string> = {
  absent: "absent du document",
  contradictory: "valeurs contradictoires",
  illegible: "illisible",
};
export const STATUS_LABELS: Record<FieldStatus, string> = {
  proposed: "Proposé",
  confirmed: "Vérifié",
  manual: "Saisi",
  to_check: "À vérifier",
};

export type CoverageKind = "contract" | "amendment";
export type CoverageExtraction = {
  kind: CoverageKind;
  pages: number;
  /** Pages sans texte lisible (un scan, une page abîmée), alors que d'autres en ont. */
  illegiblePages: number[];
  /** Le document entier ne se lit pas : saisie à la main. */
  unreadable: boolean;
  fields: CoverageFields;
};

const MAX_EXCERPT = 240;
const MAX_ITEMS = 30;
/** En dessous, une page n'a pas de texte utile (scan, page de garde vide). */
const MIN_PAGE_CHARS = 12;

/** Minuscules, sans accents ni apostrophes typographiques : pour reconnaître, jamais pour afficher. */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘`]/g, "'")
    .replace(/[º°]/g, "°")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function excerpt(line: string): string {
  const clean = line.replace(/\s+/g, " ").trim();
  return clean.length > MAX_EXCERPT ? `${clean.slice(0, MAX_EXCERPT - 1)}…` : clean;
}

/** Un texte qui ne se lit pas : caractère de remplacement, ou trop peu de lettres. */
export function looksIllegible(text: string): boolean {
  if (text.includes("\uFFFD")) return true;
  const visible = text.replace(/\s/g, "");
  if (!visible) return true;
  const letters = (visible.match(/[\p{L}\p{N}]/gu) ?? []).length;
  return letters / visible.length < 0.5;
}

const MONTHS: Record<string, number> = {
  janvier: 1,
  fevrier: 2,
  mars: 3,
  avril: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  decembre: 12,
};

function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Les dates écrites dans un texte (« 01/01/2027 », « 1er janvier 2027 »), au format AAAA-MM-JJ, dans l'ordre. */
export function frenchDates(text: string): string[] {
  const found: { at: number; value: string }[] = [];
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) {
    const value = iso(Number(m[3]), Number(m[2]), Number(m[1]));
    if (value) found.push({ at: m.index!, value });
  }
  const folded = fold(text);
  for (const m of folded.matchAll(
    /\b(\d{1,2})(?:er)? (janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre) (\d{4})\b/g,
  )) {
    const value = iso(Number(m[3]), MONTHS[m[2]!]!, Number(m[1]));
    if (value) found.push({ at: m.index!, value });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.value);
}

type Line = { page: number; text: string; folded: string };

function linesOf(pages: readonly string[]): Line[] {
  const lines: Line[] = [];
  pages.forEach((text, index) => {
    for (const raw of text.split("\n")) {
      const t = raw.replace(/\s+/g, " ").trim();
      if (t) lines.push({ page: index + 1, text: t, folded: fold(t) });
    }
  });
  return lines;
}

/** « Libellé : valeur » ; le libellé se reconnaît sur le texte replié. */
const LABELS: Record<"insurer" | "contractNumber" | "periodStart" | "periodEnd", RegExp> = {
  insurer: /^(organisme( assureur)?|assureur|compagnie( d'assurances?)?|mutualite|mutuelle|caisse)\s*:/,
  contractNumber: /^((n°|no|numero|num\.?)\s*(de |du )?(contrat|police|affiliation)|(contrat|police)\s*(n°|no|numero))\s*:?/,
  periodStart: /^(date d'effet|date de prise d'effet|prise d'effet|debut( de (la )?couverture)?|en vigueur (le|du|a partir du))\s*:?/,
  periodEnd: /^(date de fin|fin( de (la )?couverture)?|echeance|expire le|valable jusqu'au)\s*:?/,
};
const PERIOD = /^(periode|couverture|validite|duree)( de (la )?couverture)?\s*:?\s*du\b/;

function valueAfterLabel(line: Line, label: RegExp): string | null {
  const m = line.folded.match(label);
  if (!m) return null;
  // Le texte d'origine, après le libellé (même longueur une fois replié, sauf espaces doubles déjà retirés).
  const colon = line.text.indexOf(":");
  const rest = colon >= 0 && colon <= m[0].length + 2 ? line.text.slice(colon + 1) : line.text.slice(m[0].length);
  const value = rest.replace(/^[\s:]+/, "").trim();
  return value || null;
}

function scalar(values: { value: string; citation: Citation; legible: boolean }[]): ScalarField {
  const legible = values.filter((v) => v.legible);
  if (!values.length) return { value: null, status: "to_check", reason: "absent", citations: [], candidates: [] };
  if (!legible.length) {
    return { value: null, status: "to_check", reason: "illegible", citations: values.map((v) => v.citation), candidates: [] };
  }
  const distinct = [...new Map(legible.map((v) => [fold(v.value), v])).values()];
  if (distinct.length > 1) {
    return {
      value: null,
      status: "to_check",
      reason: "contradictory",
      citations: [],
      candidates: distinct.map((v) => ({ value: v.value, citation: v.citation })),
    };
  }
  return {
    value: distinct[0]!.value,
    status: "proposed",
    reason: null,
    citations: legible.map((v) => v.citation),
    candidates: [],
  };
}

const SECTIONS: Record<ListFieldName | "procedure", RegExp> = {
  guarantees: /^(garanties?( couvertes| souscrites)?|prestations( couvertes)?|ce qui est couvert|tableau des garanties)$/,
  exclusions: /^(exclusions?|ce qui n'est pas couvert|non couverts?|risques exclus)$/,
  proofs: /^(justificatifs?( a fournir)?|pieces (justificatives|a fournir|a joindre)|documents a (fournir|joindre))$/,
  procedure:
    /^(procedure|en cas de (sinistre|demande|remboursement|hospitalisation)|comment (introduire|demander|obtenir)\b.*|demande de remboursement)$/,
  deadlines: /^(delais?( a respecter)?)$/,
};
/** Un titre qui ferme une section sans en ouvrir une qu'on lit. */
const OTHER_HEADING =
  /^(article \d+|chapitre\b|titre \d+|conditions? (generales|particulieres)|signatures?|annexes?|definitions?|cotisations?|primes?)\b/;

function headingOf(line: Line): keyof typeof SECTIONS | "other" | null {
  if (line.text.length > 70) return null;
  const bare = line.folded.replace(/^(\d+|[ivx]+)[.)]\s*/, "").replace(/\s*:$/, "");
  for (const [name, pattern] of Object.entries(SECTIONS)) if (pattern.test(bare)) return name as keyof typeof SECTIONS;
  return OTHER_HEADING.test(bare) && !line.text.includes(":") ? "other" : null;
}

const BULLET = /^([-•*–·]|[a-z0-9][.)])\s+/i;
/** Une ligne qui dit un délai, où qu'elle soit (« dans les 30 jours », « stage d'attente de 6 mois »). */
const DEADLINE =
  /\b(dans les|endeans les|dans un delai de|delai de|au plus tard|sous) \d+ (jours?|mois|semaines?|ans?)\b|stage d'attente|delai d'attente|delai de carence|\bcarence\b/;

function sections(lines: readonly Line[]): Record<keyof typeof SECTIONS, Line[]> {
  const out: Record<keyof typeof SECTIONS, Line[]> = { guarantees: [], exclusions: [], proofs: [], procedure: [], deadlines: [] };
  let current: keyof typeof SECTIONS | null = null;
  for (const line of lines) {
    const heading = headingOf(line);
    if (heading) {
      current = heading === "other" ? null : heading;
      continue;
    }
    if (current) out[current].push(line);
  }
  return out;
}

function items(lines: readonly Line[]): ListItem[] {
  const list: ListItem[] = [];
  for (const line of lines) {
    if (looksIllegible(line.text)) continue;
    const bullet = BULLET.test(line.text);
    const text = line.text.replace(BULLET, "").trim();
    const previous = list.at(-1);
    // Une ligne sans puce qui commence en minuscule continue l'élément d'avant (texte coupé en fin de ligne).
    if (!bullet && previous && /^[a-zà-ÿ]/.test(text) && previous.citation?.page === line.page) {
      previous.text = `${previous.text} ${text}`;
      continue;
    }
    list.push({ text, citation: { page: line.page, excerpt: excerpt(line.text) } });
    if (list.length >= MAX_ITEMS) break;
  }
  return list;
}

function listField(found: ListItem[], sectionHadIllegible: boolean): ListField {
  if (found.length) return { items: found, status: "proposed", reason: null };
  return { items: [], status: "to_check", reason: sectionHadIllegible ? "illegible" : "absent" };
}

export function emptyFields(reason: CheckReason = "absent"): CoverageFields {
  const s = (): ScalarField => ({ value: null, status: "to_check", reason, citations: [], candidates: [] });
  const l = (): ListField => ({ items: [], status: "to_check", reason });
  return {
    insurer: s(),
    contractNumber: s(),
    periodStart: s(),
    periodEnd: s(),
    procedure: s(),
    guarantees: l(),
    exclusions: l(),
    proofs: l(),
    deadlines: l(),
  };
}

/** Lit un contrat de couverture, page par page. */
export function extractCoverage(pages: readonly string[]): CoverageExtraction {
  const total = pages.join("").replace(/\s/g, "").length;
  if (total < 40) {
    return {
      kind: "contract",
      pages: pages.length,
      illegiblePages: pages.map((_, i) => i + 1),
      unreadable: true,
      fields: emptyFields("illegible"),
    };
  }
  const illegiblePages = pages
    .map((text, i) => ({ page: i + 1, text }))
    .filter((p) => p.text.replace(/\s/g, "").length < MIN_PAGE_CHARS || looksIllegible(p.text))
    .map((p) => p.page);
  const lines = linesOf(pages);
  const opening = lines.filter((l) => l.page === 1).slice(0, 4);
  const kind: CoverageKind = opening.some((l) => /\bavenant\b/.test(l.folded)) ? "amendment" : "contract";

  const found: Record<
    "insurer" | "contractNumber" | "periodStart" | "periodEnd",
    { value: string; citation: Citation; legible: boolean }[]
  > = {
    insurer: [],
    contractNumber: [],
    periodStart: [],
    periodEnd: [],
  };
  for (const line of lines) {
    const citation = { page: line.page, excerpt: excerpt(line.text) };
    const legible = !looksIllegible(line.text);
    for (const name of ["insurer", "contractNumber"] as const) {
      const value = valueAfterLabel(line, LABELS[name]);
      if (value) found[name].push({ value: value.slice(0, 200), citation, legible: legible && !looksIllegible(value) });
    }
    for (const name of ["periodStart", "periodEnd"] as const) {
      const value = valueAfterLabel(line, LABELS[name]);
      if (!value) continue;
      const date = frenchDates(value)[0];
      // Un libellé de date sans date lisible : c'est une valeur illisible, pas une absence.
      found[name].push({ value: date ?? value.slice(0, 60), citation, legible: legible && date !== undefined });
    }
    if (PERIOD.test(line.folded)) {
      const dates = frenchDates(line.text);
      if (dates[0]) found.periodStart.push({ value: dates[0], citation, legible });
      if (dates[1]) found.periodEnd.push({ value: dates[1], citation, legible });
    }
  }

  const bySection = sections(lines);
  const illegibleIn = (list: Line[]) => list.some((l) => looksIllegible(l.text));
  const deadlineItems = items(bySection.deadlines);
  const seen = new Set(deadlineItems.map((i) => fold(i.text)));
  // Un délai écrit ailleurs (dans les garanties, la procédure) compte aussi : il ne doit pas passer inaperçu.
  for (const line of lines) {
    if (!DEADLINE.test(line.folded) || looksIllegible(line.text)) continue;
    const text = line.text.replace(BULLET, "").trim();
    if (seen.has(fold(text))) continue;
    seen.add(fold(text));
    deadlineItems.push({ text, citation: { page: line.page, excerpt: excerpt(line.text) } });
  }

  const procedureLines = bySection.procedure.filter((l) => !looksIllegible(l.text));
  const procedure: ScalarField = procedureLines.length
    ? {
        value: procedureLines
          .map((l) => l.text.replace(BULLET, ""))
          .join("\n")
          .slice(0, 2000),
        status: "proposed",
        reason: null,
        citations: procedureLines.slice(0, 3).map((l) => ({ page: l.page, excerpt: excerpt(l.text) })),
        candidates: [],
      }
    : {
        value: null,
        status: "to_check",
        reason: illegibleIn(bySection.procedure) ? "illegible" : "absent",
        citations: [],
        candidates: [],
      };

  return {
    kind,
    pages: pages.length,
    illegiblePages,
    unreadable: false,
    fields: {
      insurer: scalar(found.insurer),
      contractNumber: scalar(found.contractNumber),
      periodStart: scalar(found.periodStart),
      periodEnd: scalar(found.periodEnd),
      procedure,
      guarantees: listField(items(bySection.guarantees), illegibleIn(bySection.guarantees)),
      exclusions: listField(items(bySection.exclusions), illegibleIn(bySection.exclusions)),
      proofs: listField(items(bySection.proofs), illegibleIn(bySection.proofs)),
      deadlines: listField(deadlineItems.slice(0, MAX_ITEMS), illegibleIn(bySection.deadlines)),
    },
  };
}

/**
 * Une nouvelle lecture ne défait jamais ce qu'Alex a vérifié ou saisi : seuls
 * les champs encore « proposé » ou « à vérifier » prennent la nouvelle lecture.
 */
export function keepChecked(previous: CoverageFields | null, next: CoverageFields): CoverageFields {
  if (!previous) return next;
  const merged = { ...next } as CoverageFields;
  for (const name of FIELD_NAMES) {
    const before = previous[name];
    if (before.status === "confirmed" || before.status === "manual") (merged as Record<FieldName, unknown>)[name] = before;
  }
  return merged;
}

export function countToCheck(fields: CoverageFields): number {
  return FIELD_NAMES.filter((name) => fields[name].status === "to_check").length;
}

/** Valeurs lues mais pas encore relues par Alex : elles ne sont pas vérifiées. */
export function countProposed(fields: CoverageFields): number {
  return FIELD_NAMES.filter((name) => fields[name].status === "proposed").length;
}

/** L'état d'une fiche en une phrase courte (« 2 à vérifier · 7 proposées, à relire »). */
export function coverageState(toCheck: number, proposed: number): string {
  const parts: string[] = [];
  if (toCheck) parts.push(`${toCheck} à vérifier`);
  if (proposed) parts.push(`${proposed} proposée${proposed > 1 ? "s" : ""}, à relire`);
  return parts.length ? parts.join(" · ") : "Tout est vérifié ou saisi";
}

/** La clé d'une garantie (« Ambulance » dans « Ambulance : 250 € ») : ce qu'un avenant remplace. */
export function itemKey(text: string): string {
  const head = text.split(/\s*[:—–]\s*/)[0] ?? text;
  return fold(head);
}

export type EffectiveItem = ListItem & { fromAmendment: string | null };

/**
 * Ce que dit le contrat une fois ses avenants appliqués, pour une liste : un
 * élément d'avenant remplace celui du contrat qui porte la même clé, sinon il
 * s'ajoute. Les avenants sont pris dans l'ordre de leur date d'effet.
 */
export function effectiveItems(
  base: readonly ListItem[],
  amendments: readonly { documentId: string; effectiveOn: string | null; items: readonly ListItem[] }[],
): EffectiveItem[] {
  const result: EffectiveItem[] = base.map((i) => ({ ...i, fromAmendment: null }));
  const ordered = [...amendments].sort((a, b) => (a.effectiveOn ?? "").localeCompare(b.effectiveOn ?? ""));
  for (const amendment of ordered) {
    for (const item of amendment.items) {
      const at = result.findIndex((r) => itemKey(r.text) === itemKey(item.text));
      const next = { ...item, fromAmendment: amendment.documentId };
      if (at >= 0) result[at] = next;
      else result.push(next);
    }
  }
  return result;
}

/** Deux fiches qui semblent décrire le même contrat (même numéro, même nature, même date d'effet). */
export function sameContract(a: CoverageFields, aKind: CoverageKind, b: CoverageFields, bKind: CoverageKind): boolean {
  const number = (f: CoverageFields) => (f.contractNumber.value ? fold(f.contractNumber.value).replace(/[\s.-]/g, "") : null);
  return aKind === bKind && number(a) !== null && number(a) === number(b) && (a.periodStart.value ?? "") === (b.periodStart.value ?? "");
}
