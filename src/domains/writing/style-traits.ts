import { z } from "zod";
import { address } from "./protect";

/**
 * « Mon style personnel » (Communication V7, M10, étape 13A) : des préférences lues dans les mails envoyés par Alex —
 * salutation, formule de fin, registre, longueur, tournures. Tout sort de listes fermées : un profil ne peut contenir
 * ni une phrase, ni un nom, ni un sujet d'un mail. Pur.
 */
export const RELATIONS = ["proches", "pro", "autres"] as const;
export type StyleRelation = (typeof RELATIONS)[number];
export const RELATION_LABEL: Record<StyleRelation, string> = {
  proches: "Proches",
  pro: "Contacts professionnels et associatifs",
  autres: "Autres destinataires",
};

const GREETINGS = [
  ["bonjour", "Bonjour"],
  ["bonsoir", "Bonsoir"],
  ["salut", "Salut"],
  ["hello", "Hello"],
  ["coucou", "Coucou"],
  ["cher", "Cher, chère"],
  ["dag", "Dag"],
  ["beste", "Beste"],
  ["hi", "Hi"],
  ["dear", "Dear"],
] as const;
const CLOSINGS = [
  ["cordialement", "Cordialement"],
  ["bien-a-toi", "Bien à toi"],
  ["bien-a-vous", "Bien à vous"],
  ["bonne-journee", "Bonne journée"],
  ["belle-journee", "Belle journée"],
  ["a-bientot", "À bientôt"],
  ["amicalement", "Amicalement"],
  ["merci", "Merci"],
  ["merci-d-avance", "Merci d'avance"],
  ["bises", "Bises"],
  ["best-regards", "Best regards"],
  ["mvg", "Met vriendelijke groeten"],
  ["groetjes", "Groetjes"],
] as const;
const PHRASES = [
  ["n-hesite-pas", "n'hésite pas / n'hésitez pas", /\bn['’]h[ée]site[sz]? pas\b/iu],
  ["du-coup", "du coup", /\bdu coup\b/iu],
  ["en-gros", "en gros", /\ben gros\b/iu],
  ["par-contre", "par contre", /\bpar contre\b/iu],
  ["pas-de-souci", "pas de souci", /\bpas de soucis?\b/iu],
  ["super", "super", /\bsuper\b/iu],
  ["avec-plaisir", "avec plaisir", /\bavec plaisir\b/iu],
  ["dis-moi", "dis-moi / dites-moi", /\b(?:dis|dites)-moi\b/iu],
  ["je-reviens-vers", "je reviens vers toi / vous", /\bje reviens? vers (?:toi|vous)\b/iu],
  ["au-plaisir", "au plaisir", /\bau plaisir\b/iu],
] as const;

type Ids<T extends readonly (readonly [string, ...unknown[]])[]> = [T[number][0], ...T[number][0][]];
const ids = <T extends readonly (readonly [string, ...unknown[]])[]>(list: T) => list.map((x) => x[0]) as Ids<T>;
const labels = (list: readonly (readonly [string, string, ...unknown[]])[]) => Object.fromEntries(list.map((x) => [x[0], x[1]]));

export const STYLE_CHOICES = {
  greeting: { label: "Salutation", options: { aucune: "Aucune", ...labels(GREETINGS) } },
  greetingName: { label: "Prénom dans la salutation", options: { oui: "Oui", non: "Non" } },
  closing: { label: "Formule de fin", options: { aucune: "Aucune", ...labels(CLOSINGS) } },
  register: { label: "Registre", options: { tu: "Tutoiement", vous: "Vouvoiement", selon: "Selon la personne" } },
  length: { label: "Longueur d'un mail", options: { court: "Court", moyen: "Moyen", long: "Long" } },
  sentences: { label: "Phrases", options: { courtes: "Courtes", moyennes: "Moyennes", longues: "Longues" } },
  exclamations: { label: "Points d'exclamation", options: { souvent: "Souvent", parfois: "Parfois", rarement: "Rarement" } },
  emoji: { label: "Emoji", options: { oui: "Oui", non: "Non" } },
} as const;

export const styleTraitsSchema = z.strictObject({
  greeting: z.enum(["aucune", ...ids(GREETINGS)]),
  greetingName: z.enum(["oui", "non"]),
  closing: z.enum(["aucune", ...ids(CLOSINGS)]),
  register: z.enum(["tu", "vous", "selon"]),
  length: z.enum(["court", "moyen", "long"]),
  sentences: z.enum(["courtes", "moyennes", "longues"]),
  exclamations: z.enum(["souvent", "parfois", "rarement"]),
  emoji: z.enum(["oui", "non"]),
  phrases: z.array(z.enum(ids(PHRASES))).max(5),
});
export type StyleTraits = z.infer<typeof styleTraitsSchema>;
export const PHRASE_LABEL: Record<string, string> = labels(PHRASES);

/** En dessous, un profil dirait plus le hasard que le style : SYLAS reste neutre. */
export const MIN_SAMPLES = 5;

const words = (s: string) => s.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/’/g, "'")
    .trim();
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
const share = (list: boolean[]) => (list.length ? list.filter(Boolean).length / list.length : 0);

/** La valeur portée par au moins 40 % des mails, sinon `null` : aucune habitude nette. */
function habit<T extends string>(list: (T | null)[]): T | null {
  const counts = new Map<T, number>();
  for (const v of list) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] / list.length >= 0.4 ? best[0] : null;
}

const greetingOf = (text: string): { id: StyleTraits["greeting"]; named: boolean } | null => {
  const line = text.split("\n").find((l) => l.trim()) ?? "";
  const m = /^(bonjour|bonsoir|salut|hello|coucou|chere?s?|dag|beste|hi|dear)\b([^,!.\n]{0,60})/.exec(fold(line));
  if (!m) return null;
  const id = m[1]!.startsWith("cher") ? "cher" : (m[1] as StyleTraits["greeting"]);
  return { id, named: words(m[2]!) > 0 && !/^\s*(?:a|tout|toutes|tous|madame|monsieur)\b/.test(m[2]!) };
};
const closingOf = (text: string): StyleTraits["closing"] | null => {
  // La formule est dans les quatre dernières lignes ; la plus précise d'abord (« Merci d'avance » avant « Merci »).
  const tail = text
    .split("\n")
    .filter((l) => l.trim())
    .slice(-4)
    .filter((l) => words(l) <= 8)
    .map(fold);
  const found = [...CLOSINGS]
    .sort((a, b) => b[1].length - a[1].length)
    .find(([, label]) => tail.some((l) => l.startsWith(fold(label)) || l.includes(`, ${fold(label)}`)));
  return found?.[0] ?? null;
};

/** Le style de plusieurs textes ; `null` s'il y en a trop peu. */
export function readStyle(texts: readonly string[]): StyleTraits | null {
  if (texts.length < MIN_SAMPLES) return null;
  const greetings = texts.map(greetingOf);
  const greeting = habit(greetings.map((g) => g?.id ?? "aucune")) ?? "aucune";
  const registers = texts.map(address);
  const said = registers.filter((r) => r !== null);
  const register = said.length
    ? share(said.map((r) => r === "tu")) >= 0.8
      ? "tu"
      : share(said.map((r) => r === "vous")) >= 0.8
        ? "vous"
        : "selon"
    : "selon";
  const size = median(texts.map(words));
  const sentence = median(
    texts.flatMap((t) =>
      t
        .split(/[.!?…]+\s|\n+/)
        .map(words)
        .filter((n) => n >= 3),
    ),
  );
  const exclaim = share(texts.map((t) => t.includes("!")));
  return {
    greeting,
    greetingName: share(greetings.filter((g) => g !== null).map((g) => g.named)) >= 0.5 ? "oui" : "non",
    closing: habit(texts.map(closingOf)) ?? "aucune",
    register,
    length: size <= 60 ? "court" : size <= 150 ? "moyen" : "long",
    sentences: sentence <= 11 ? "courtes" : sentence <= 20 ? "moyennes" : "longues",
    exclamations: exclaim >= 0.6 ? "souvent" : exclaim >= 0.25 ? "parfois" : "rarement",
    emoji: share(texts.map((t) => /\p{Extended_Pictographic}/u.test(t))) >= 0.3 ? "oui" : "non",
    phrases: PHRASES.map(([id, , re]) => ({ id, n: share(texts.map((t) => re.test(t))) }))
      .filter((p) => p.n >= 0.2)
      .sort((a, b) => b.n - a.n)
      .slice(0, 5)
      .map((p) => p.id),
  };
}

const option = (key: keyof typeof STYLE_CHOICES, traits: StyleTraits) =>
  (STYLE_CHOICES[key].options as Record<string, string>)[traits[key]]!;

/** Le profil en une phrase, pour l'écran. */
export function describeStyle(t: StyleTraits): string {
  return [
    t.greeting === "aucune" ? "sans salutation" : `« ${option("greeting", t)}${t.greetingName === "oui" ? " + prénom" : ""} »`,
    t.closing === "aucune" ? "sans formule de fin" : `« ${option("closing", t)} »`,
    option("register", t).toLowerCase(),
    `mails ${{ court: "courts", moyen: "moyens", long: "longs" }[t.length]}`,
    `phrases ${t.sentences}`,
  ].join(" · ");
}

/** Le profil en consigne pour l'IA : des préférences, jamais un extrait. */
export function styleInstruction(t: StyleTraits): string {
  const lines = [
    `phrases ${t.sentences}`,
    t.register === "selon"
      ? "garde le tutoiement ou le vouvoiement du passage"
      : `${option("register", t).toLowerCase()} (sauf si le passage fait déjà l'autre choix)`,
    t.greeting === "aucune"
      ? "pas de salutation"
      : `si le passage contient déjà une salutation, préfère « ${option("greeting", t)} »${t.greetingName === "oui" ? " suivi du prénom déjà cité" : ""}`,
    t.closing === "aucune"
      ? "pas de formule de fin"
      : `si le passage contient déjà une formule de fin, préfère « ${option("closing", t)} »`,
    `points d'exclamation : ${t.exclamations}`,
    t.emoji === "oui" ? "un emoji est possible" : "pas d'emoji",
    `va ${{ court: "à l'essentiel", moyen: "droit au but sans être sec", long: "au bout des explications" }[t.length]}`,
    ...(t.phrases.length ? [`tournures familières possibles, sans les forcer : ${t.phrases.map((p) => PHRASE_LABEL[p]).join(", ")}`] : []),
  ];
  return `Réécris le passage dans le style habituel d'Alex, avec le même sens et la même longueur environ :\n${lines.map((l) => `- ${l}`).join("\n")}`;
}
