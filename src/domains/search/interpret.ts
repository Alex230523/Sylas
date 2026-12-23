/**
 * Recherche universelle (Communication V7, 12.3 et C3 « Poser la question ») : une question en français devient une
 * recherche STRUCTURÉE, faite de filtres que l'écran montre un par un et qu'Alex peut retirer ou changer. Fichier
 * pur, sans IA : la recherche marche sans réseau, et rien d'autre qu'une recherche autorisée ne peut en sortir.
 *
 * Ce que l'interprétation sait lire : la source (mails, messages, contacts, documents), une période (« ce
 * trimestre », « le mois dernier », « en mars »…), un montant (« au-dessus de 500 € »), un sujet (factures,
 * réunions), un état de réponse (« auxquels je n'ai pas répondu », « qui n'ont pas répondu »), « le dernier »,
 * un projet existant, et quatre questions sur le carnet (croisés à un lieu, langue parlée, organismes liés à
 * plusieurs projets, qui peut présenter). Le reste devient des mots à chercher.
 */
export const SOURCES = ["mails", "messages", "contacts", "documents"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABEL: Record<Source, string> = { mails: "Mails", messages: "Messages", contacts: "Contacts", documents: "Documents" };

export type Period = { from: string; to: string; label: string };
export type ReplyState = "awaiting-me" | "awaiting-them";
export type Intent =
  | { kind: "met"; place: string | null }
  | { kind: "language"; language: string }
  | { kind: "skill"; skill: string }
  | { kind: "organizations"; projects: number }
  | { kind: "introduce"; person: string };

export type Plan = {
  sources: Source[];
  terms: string[];
  period: Period | null;
  /** En centimes. */
  amount: { min: number | null; max: number | null } | null;
  topic: "invoice" | "meeting" | null;
  reply: ReplyState | null;
  latest: boolean;
  contextId: string | null;
  intent: Intent | null;
};

export type Chip = { key: keyof Plan | "source"; label: string; value?: string };

/** L’apostrophe du clavier de l’iPhone (’) se lit comme l’apostrophe droite. */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’ʼ]/g, "'").toLowerCase();

const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const NUMBERS: Record<string, number> = { deux: 2, trois: 3, quatre: 4, cinq: 5, plusieurs: 2 };

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
function parts(today: string) {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  return { y, m: m - 1, d };
}

/** La période dite dans la question, en jours de Bruxelles : [from, to[. */
export function readPeriod(question: string, today: string): { period: Period; match: string } | null {
  const q = fold(question);
  const { y, m, d } = parts(today);
  const weekday = (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7;
  const rules: [RegExp, () => Period][] = [
    [/\baujourd'?hui\b/, () => ({ from: today, to: iso(y, m, d + 1), label: "aujourd'hui" })],
    [/\bhier\b/, () => ({ from: iso(y, m, d - 1), to: today, label: "hier" })],
    [/\bcette semaine\b/, () => ({ from: iso(y, m, d - weekday), to: iso(y, m, d - weekday + 7), label: "cette semaine" })],
    [
      /\bla semaine (?:derniere|passee)\b/,
      () => ({ from: iso(y, m, d - weekday - 7), to: iso(y, m, d - weekday), label: "la semaine dernière" }),
    ],
    [/\b(?:ce mois(?:-ci)?|du mois)\b/, () => ({ from: iso(y, m, 1), to: iso(y, m + 1, 1), label: "ce mois-ci" })],
    [/\ble mois (?:dernier|passe)\b/, () => ({ from: iso(y, m - 1, 1), to: iso(y, m, 1), label: "le mois dernier" })],
    [
      /\bce trimestre\b|\bdu trimestre\b/,
      () => ({ from: iso(y, Math.floor(m / 3) * 3, 1), to: iso(y, Math.floor(m / 3) * 3 + 3, 1), label: "ce trimestre" }),
    ],
    [
      /\ble trimestre (?:dernier|passe)\b/,
      () => ({ from: iso(y, Math.floor(m / 3) * 3 - 3, 1), to: iso(y, Math.floor(m / 3) * 3, 1), label: "le trimestre dernier" }),
    ],
    [/\bcette annee\b/, () => ({ from: iso(y, 0, 1), to: iso(y + 1, 0, 1), label: "cette année" })],
    [/\bl'annee (?:derniere|passee)\b/, () => ({ from: iso(y - 1, 0, 1), to: iso(y, 0, 1), label: `l'année dernière (${y - 1})` })],
  ];
  for (const [re, make] of rules) {
    const match = q.match(re);
    if (match) return { period: make(), match: match[0] };
  }
  const days = q.match(/\bles (\d{1,3}) derniers jours\b/);
  if (days) {
    const n = Number(days[1]);
    return { period: { from: iso(y, m, d - n), to: iso(y, m, d + 1), label: `les ${n} derniers jours` }, match: days[0] };
  }
  const month = q.match(new RegExp(`\\b(?:en|depuis) (${MONTHS.join("|")})(?: (\\d{4}))?\\b`));
  if (month) {
    const index = MONTHS.indexOf(month[1]!);
    const since = month[0].startsWith("depuis");
    // Sans année : le mois écoulé le plus récent (en décembre, « en mars » désigne mars de cette année).
    const year = month[2] ? Number(month[2]) : index > m ? y - 1 : y;
    const name = `${month[1]!.replace("fevrier", "février").replace("aout", "août").replace("decembre", "décembre")} ${year}`;
    return {
      period: since
        ? { from: iso(year, index, 1), to: iso(y, m, d + 1), label: `depuis ${name}` }
        : { from: iso(year, index, 1), to: iso(year, index + 1, 1), label: name },
      match: month[0],
    };
  }
  const year = q.match(/\ben (20\d{2})\b/);
  if (year) {
    const n = Number(year[1]);
    return { period: { from: iso(n, 0, 1), to: iso(n + 1, 0, 1), label: `en ${n}` }, match: year[0] };
  }
  return null;
}

const amountOf = (raw: string) =>
  Math.round(
    Number(
      raw
        .replace(/[\s\u00a0\u202f]/g, "")
        .replace(/\.(?=\d{3}\b)/g, "")
        .replace(",", "."),
    ) * 100,
  );

function readAmount(q: string): { amount: NonNullable<Plan["amount"]>; match: string } | null {
  // « € » n'est pas une lettre : une fin de mot (\b) ne le suivrait pas, d'où la lecture qui exige l'absence de lettre.
  const value = String.raw`(\d[\d\s\u00a0\u202f.]*?(?:,\d{1,2})?)`;
  const unit = String.raw`\s*(?:€|euros?|eur)(?![\p{L}])`;
  const between = q.match(new RegExp(String.raw`\bentre ${value}(?:${unit})? et ${value}${unit}`, "u"));
  if (between) return { amount: { min: amountOf(between[1]!), max: amountOf(between[2]!) }, match: between[0] };
  const above = q.match(
    new RegExp(String.raw`(?:\bau[- ]dessus de|\bplus de|\bsuperieure?s? a|\bd'au moins|\bminimum|>)\s*${value}${unit}`, "u"),
  );
  if (above) return { amount: { min: amountOf(above[1]!), max: null }, match: above[0] };
  const below = q.match(new RegExp(String.raw`(?:\ben[- ]dessous de|\bmoins de|\binferieure?s? a|\bmaximum|<)\s*${value}${unit}`, "u"));
  if (below) return { amount: { min: null, max: amountOf(below[1]!) }, match: below[0] };
  return null;
}

const STOP = new Set(
  `le la les l de des du d un une et ou a au aux en pour sur avec dans par mon ma mes ton ta tes son sa ses ce cet cette ces qui que quoi quel quels quelle quelles
  est sont ai as a j je moi me m tu te il elle on nous vous ils elles y ne n pas plus tous toutes tout toute
  retrouve retrouver trouve trouver cherche chercher montre montrer donne donner liste lister affiche afficher
  concernant concerne propos sujet parlant parle parlent avoir eu ete fait faire
  demande demandes question questions information informations proposition propositions
  mail mails courriel courriels email emails message messages contact contacts personne personnes document documents fichier fichiers
  dernier derniere derniers dernieres recent recente recents recentes plus quand ou comment combien
  the of to in on for about please`
    .split(/\s+/)
    .filter(Boolean),
);

export type ContextOption = { id: string; label: string };

/** Interprète une question. `contexts` : les projets EXISTANTS, seuls reconnus comme projets. */
export function interpret(question: string, today: string, contexts: readonly ContextOption[] = []): Plan {
  let rest = ` ${fold(question)} `;
  const take = (match: string | undefined | null) => {
    if (match) rest = rest.replace(match, " ");
  };
  const plan: Plan = {
    sources: [],
    terms: [],
    period: null,
    amount: null,
    topic: null,
    reply: null,
    latest: false,
    contextId: null,
    intent: null,
  };

  // Les questions sur le carnet d'abord : leurs mots ne sont pas des mots à chercher.
  const met = rest.match(
    /\bqui (?:ai-je|j'ai) (?:croise|rencontre|vu)\b(?: (?:a|au|en) ([a-z' -]+?))?(?=\s+(?:le|la|les|cette|ce|en|depuis|hier|aujourd)\b|\s*\?|\s*$)/,
  );
  if (met) {
    const place = met[1]?.trim() ?? null;
    plan.intent = { kind: "met", place: place ? restoreCase(question, place) : null };
    take(met[0]);
  }
  const language = rest.match(/\bqui parle(?:nt)? (?:le |l')?([a-z]+)\b/);
  if (!plan.intent && language) {
    plan.intent = { kind: "language", language: language[1]! };
    take(language[0]);
  }
  // « Qui peut m'aider en fundraising ? », « Qui s'y connaît en comptabilité parmi les contacts de… ? »
  const skill = rest.match(
    /\bqui (?:(?:peut|pourrait|saurait) m'aider (?:en|avec|pour|sur|dans)|s'y connait en) (?:les |le |la |l'|une |un |du |des )?(.+?)(?=\s+(?:parmi|chez|dans)\b|\s*\?|\s*$)/,
  );
  if (!plan.intent && skill) {
    plan.intent = { kind: "skill", skill: restoreCase(question, skill[1]!.trim()) };
    take(skill[0]);
  }
  const organizations = rest.match(
    /\b(?:organismes?|organisations?|entreprises?|associations?)\b.*?\b(?:lie|lies|liee|liees|relie|relies)\b.*?\b(\d+|deux|trois|quatre|cinq|plusieurs)\b.*?\bprojets?\b/,
  );
  if (!plan.intent && organizations) {
    const n = organizations[1]!;
    plan.intent = { kind: "organizations", projects: Math.max(2, Number(n) || NUMBERS[n] || 2) };
    take(organizations[0]);
  }
  const introduce = rest.match(/\bqui (?:peut|pourrait) me presenter (?:a|au|aux) (.+?)\s*\??\s*$/);
  if (!plan.intent && introduce) {
    plan.intent = { kind: "introduce", person: restoreCase(question, introduce[1]!.trim()) };
    take(introduce[0]);
  }
  if (plan.intent) plan.sources = ["contacts"];

  const period = readPeriod(question, today);
  if (period) {
    plan.period = period.period;
    take(period.match);
  }
  const amount = readAmount(rest);
  if (amount) {
    plan.amount = amount.amount;
    take(amount.match);
  }

  const theirs = rest.match(
    /\b(?:n'ont pas|n'a pas|ne m'ont pas|ne m'a pas|toujours pas|jamais) (?:encore )?repondu\b|\bsans reponse de leur part\b/,
  );
  const mine = rest.match(/\b(?:je n'ai pas|j'ai pas|n'ai pas encore) repondu\b|\bsans (?:ma )?reponse\b|\ben attente de ma reponse\b/);
  if (theirs) {
    plan.reply = "awaiting-them";
    take(theirs[0]);
  } else if (mine) {
    plan.reply = "awaiting-me";
    take(mine[0]);
  }
  rest = rest.replace(/\b(?:auxquel(?:le)?s|auxquels|a qui|que)\b/g, " ");

  if (/\bfactures?\b/.test(rest)) {
    plan.topic = "invoice";
    rest = rest.replace(/\bfactures?\b/g, " ");
  } else if (/\b(?:reunions?|rendez-vous|invitations?|meetings?)\b/.test(rest)) {
    plan.topic = "meeting";
    rest = rest.replace(/\b(?:reunions?|rendez-vous|invitations?|meetings?|proposee?s?)\b/g, " ");
  }

  if (/\b(?:le|la|les) (?:dernier|derniere|derniers|dernieres|plus recent|plus recente)\b/.test(rest)) plan.latest = true;

  const explicit: Source[] = [];
  if (/\b(?:mails?|courriels?|e-?mails?)\b/.test(rest)) explicit.push("mails");
  if (/\b(?:messages?|whatsapp|messenger|instagram|slack|sms|conversations?)\b/.test(rest)) explicit.push("messages");
  if (/\b(?:contacts?|personnes?)\b/.test(rest)) explicit.push("contacts");
  if (/\b(?:documents?|fichiers?|contrats?|pdf)\b/.test(rest)) explicit.push("documents");
  if (!plan.sources.length) {
    plan.sources = explicit.length
      ? explicit
      : plan.topic === "invoice"
        ? ["mails", "documents"]
        : plan.topic === "meeting" || plan.reply
          ? ["mails", "messages"]
          : [...SOURCES];
  }
  rest = rest.replace(/\b(?:whatsapp|messenger|instagram|slack|sms|conversations?|contrats?|pdf)\b/g, " ");

  // Un projet EXISTANT nommé dans la question devient un filtre ; un mot qui ressemble à un projet, non.
  for (const c of contexts) {
    const label = fold(c.label);
    if (label.length >= 3 && new RegExp(`\\b${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(rest)) {
      plan.contextId = c.id;
      rest = rest.replace(label, " ");
      break;
    }
  }
  if (/\bpartenaires?\b/.test(rest) && plan.reply === "awaiting-them") rest = rest.replace(/\bpartenaires?\b/g, " ");

  plan.terms = [
    ...new Set(
      rest
        .replace(/[?!.,;:«»"()]/g, " ")
        .split(/\s+/)
        .map((w) => w.replace(/^(?:l|d|j|qu|n|m|s|c)'/, ""))
        .filter((w) => w.length >= 2 && !STOP.has(w)),
    ),
  ].slice(0, 8);
  return plan;
}

/** Retrouve, dans la question d'origine, l'écriture (majuscules, accents) d'un passage lu en minuscules sans accents. */
function restoreCase(question: string, folded: string): string {
  const source = fold(question);
  const at = source.indexOf(folded);
  return at >= 0 ? question.slice(at, at + folded.length) : folded;
}

const euros = (cents: number) => `${(cents / 100).toLocaleString("fr-BE", { maximumFractionDigits: 2 })} €`;

/** Les filtres interprétés, un par élément, dans l'ordre où l'écran les montre. */
export function chips(plan: Plan, contexts: readonly ContextOption[] = []): Chip[] {
  const out: Chip[] = [];
  if (plan.intent) {
    const i = plan.intent;
    out.push({
      key: "intent",
      label:
        i.kind === "met"
          ? `Rencontres confirmées${i.place ? ` à ${i.place}` : ""}`
          : i.kind === "language"
            ? `Langue parlée : ${i.language}`
            : i.kind === "skill"
              ? `Compétence : ${i.skill}`
              : i.kind === "organizations"
                ? `Organismes liés à ${i.projects} projets ou plus`
                : `Qui connaît ${i.person}`,
    });
  }
  if (plan.sources.length < SOURCES.length)
    out.push({ key: "sources", label: `Dans : ${plan.sources.map((s) => SOURCE_LABEL[s]).join(", ")}` });
  if (plan.topic) out.push({ key: "topic", label: plan.topic === "invoice" ? "Factures" : "Réunions et invitations" });
  if (plan.period) out.push({ key: "period", label: `Période : ${plan.period.label}` });
  if (plan.amount)
    out.push({
      key: "amount",
      label:
        plan.amount.min !== null && plan.amount.max !== null
          ? `Montant entre ${euros(plan.amount.min)} et ${euros(plan.amount.max)}`
          : plan.amount.min !== null
            ? `Montant au-dessus de ${euros(plan.amount.min)}`
            : `Montant en dessous de ${euros(plan.amount.max!)}`,
    });
  if (plan.reply) out.push({ key: "reply", label: plan.reply === "awaiting-me" ? "Sans réponse de ma part" : "Sans réponse reçue" });
  if (plan.contextId)
    out.push({ key: "contextId", label: `Projet : ${contexts.find((c) => c.id === plan.contextId)?.label ?? plan.contextId}` });
  if (plan.latest) out.push({ key: "latest", label: "Le plus récent" });
  if (plan.terms.length) out.push({ key: "terms", label: `Mots : ${plan.terms.join(", ")}` });
  return out;
}

/** Un plan modifié à l'écran (un filtre retiré ou changé) : relu comme une donnée, jamais exécuté sans validation. */
export function parsePlan(value: unknown): Plan | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const date = (d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const cents = (n: unknown) => n === null || (typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 1e12);
  const sources = Array.isArray(v.sources) ? v.sources.filter((s): s is Source => (SOURCES as readonly unknown[]).includes(s)) : [];
  const terms = Array.isArray(v.terms)
    ? v.terms
        .filter((t): t is string => typeof t === "string" && t.length <= 60)
        .map(fold)
        .slice(0, 8)
    : [];
  const p = v.period as Record<string, unknown> | null;
  const a = v.amount as Record<string, unknown> | null;
  const i = v.intent as Record<string, unknown> | null;
  let intent: Intent | null = null;
  if (i && i.kind === "met" && (i.place === null || (typeof i.place === "string" && i.place.length <= 100)))
    intent = { kind: "met", place: i.place as string | null };
  else if (i && i.kind === "language" && typeof i.language === "string" && i.language.length <= 40)
    intent = { kind: "language", language: i.language };
  else if (i && i.kind === "skill" && typeof i.skill === "string" && i.skill.length <= 100) intent = { kind: "skill", skill: i.skill };
  else if (i && i.kind === "organizations" && typeof i.projects === "number" && i.projects >= 2 && i.projects <= 20)
    intent = { kind: "organizations", projects: i.projects };
  else if (i && i.kind === "introduce" && typeof i.person === "string" && i.person.length <= 100)
    intent = { kind: "introduce", person: i.person };
  return {
    sources: sources.length ? [...new Set(sources)] : [...SOURCES],
    terms,
    period:
      p && date(p.from) && date(p.to) && typeof p.label === "string"
        ? { from: p.from as string, to: p.to as string, label: p.label.slice(0, 60) }
        : null,
    amount:
      a && cents(a.min) && cents(a.max) && (a.min !== null || a.max !== null)
        ? { min: a.min as number | null, max: a.max as number | null }
        : null,
    topic: v.topic === "invoice" || v.topic === "meeting" ? v.topic : null,
    reply: v.reply === "awaiting-me" || v.reply === "awaiting-them" ? v.reply : null,
    latest: v.latest === true,
    contextId: typeof v.contextId === "string" && /^[a-z0-9-]{1,64}$/.test(v.contextId) ? v.contextId : null,
    intent,
  };
}
