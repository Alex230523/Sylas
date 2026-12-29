import type { Queryable } from "../../lib/db";
import { interpret } from "../search/interpret";
import { findPaths, ME, pathGraph, searchNodes, type PathNode } from "./paths";
import { exploreSkills } from "./skills";

/**
 * « Ma carte », étape 2 : « Demander à la carte ». Une question en français devient une sélection de bulles. Des règles,
 * sans IA, et rien de nouveau n'est calculé : les compétences notées (C11), les langues des fiches, les chemins de « Qui
 * connaît qui » et le dernier échange déjà connu de la carte. Lecture seule ; une absence de réponse n'est jamais
 * présentée comme une absence dans la vie.
 */
export type MapAsk =
  | { kind: "silence"; days: number }
  | { kind: "skill"; skill: string }
  | { kind: "language"; language: string }
  | { kind: "reach"; target: string }
  | { kind: "name"; term: string };

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’ʼ]/g, "'").toLowerCase().trim();
const WORDS: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, neuf: 9, dix: 10, douze: 12 };
const UNIT: [RegExp, number][] = [
  [/^jour/, 1],
  [/^semaine/, 7],
  [/^mois/, 30],
  [/^an/, 365],
];
/** Sans durée dite (« depuis longtemps ») : six mois. */
const DEFAULT_SILENCE = 182;

/** Ce que la question demande à la carte. Pure : la même phrase donne toujours la même lecture. */
export function readMapQuestion(question: string, today: string): MapAsk | null {
  const q = fold(question).replace(/\s+/g, " ");
  if (q.length < 2) return null;
  if (
    /\b(?:pas|plus|jamais) (?:vue?s?|revue?s?|parle|ecrit|contacte|appele|eu de nouvelles|de nouvelles)\b|\bsans nouvelles?\b|\bperdue?s? de vue\b/.test(
      q,
    )
  ) {
    const span = q.match(/\bdepuis (?:plus de |au moins )?(\d+|[a-z]+) (jours?|semaines?|mois|ans?|annees?)\b/);
    const count = span ? Number(span[1]) || WORDS[span[1]!] || 0 : 0;
    const unit = span ? (UNIT.find(([re]) => re.test(span[2]!))?.[1] ?? 0) : 0;
    return { kind: "silence", days: count && unit ? Math.min(count * unit, 3650) : DEFAULT_SILENCE };
  }
  // Sans le point d'interrogation final ; en NFC, chaque lettre accentuée compte pour un caractère, comme dans `q`.
  const original = question
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*\?\s*$/, "");
  // Le nom garde ses majuscules et ses accents : il est repris tel qu'écrit, à la même place (la fin de la phrase).
  const tail = (match: RegExpMatchArray) => original.slice(-match[1]!.length).trim() || match[1]!;
  const reach = q.match(
    /^(?:comment (?:joindre|contacter|atteindre|rencontrer|approcher)|(?:le |un )?chemin (?:vers|jusqu'a)|qui connait|qui (?:peut|pourrait) me presenter (?:a|au|aux)) (?:le |la |les |l')?(.+?)\s*\??$/,
  );
  if (reach) return { kind: "reach", target: tail(reach) };
  const intent = interpret(question, today).intent;
  if (intent?.kind === "skill") return { kind: "skill", skill: intent.skill };
  if (intent?.kind === "language") return { kind: "language", language: intent.language };
  if (intent?.kind === "introduce") return { kind: "reach", target: intent.person };
  return original.length >= 2 ? { kind: "name", term: original } : null;
}

export const silenceLabel = (days: number) =>
  days % 365 === 0
    ? days === 365
      ? "un an"
      : `${days / 365} ans`
    : days >= 60
      ? `${Math.round(days / 30)} mois`
      : days % 7 === 0 && days >= 14
        ? `${days / 7} semaines`
        : `${days} jours`;

export type MapAnswerPerson = { id: string; label: string; detail: string | null };
export type MapAnswer = {
  /** Ce que la carte a compris, dit en clair. */
  understood: string;
  /** La réponse, en une phrase. */
  text: string;
  /** Ce que la réponse ne dit pas. */
  note: string | null;
  /** Les personnes à allumer (fiches) ; pour « silence » et « name », la carte les trouve elle-même. */
  people: MapAnswerPerson[];
  rule: { kind: "silence"; days: number } | { kind: "name"; term: string } | null;
  /** Les chemins trouvés, de toi à la cible, en noms. */
  paths: { steps: string[]; viaOrganization: boolean }[];
  /** Plusieurs fiches ou organisations portent ce nom : laquelle ? */
  choices: PathNode[];
};

const SHOWN_PATHS = 3;
const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export async function answerMapQuestion(
  db: Queryable,
  question: string,
  today: string,
  targetId: string | null = null,
): Promise<MapAnswer> {
  const ask = readMapQuestion(question, today);
  const base = { note: null, people: [], rule: null, paths: [], choices: [] } satisfies Partial<MapAnswer>;
  if (!ask) return { ...base, understood: "", text: "Écris un nom ou une question." };

  if (ask.kind === "silence")
    return {
      ...base,
      understood: `Sans échange connu depuis ${silenceLabel(ask.days)}`,
      text: "",
      note: "Un canal que SYLAS ne relève pas ne compte pas : aucun échange connu ne veut pas dire aucun contact.",
      rule: ask,
    };
  if (ask.kind === "name") return { ...base, understood: `Nom contenant « ${ask.term} »`, text: "", rule: ask };

  if (ask.kind === "skill" || ask.kind === "language") {
    const view = await exploreSkills(db, ask.kind === "skill" ? { q: ask.skill } : { language: ask.language });
    const people = view.hits.map((h) => ({
      id: h.id,
      label: h.name,
      detail:
        ask.kind === "language"
          ? `Parle : ${h.languages.join(", ")}`
          : h.skills.length
            ? `Compétence notée : ${h.skills.map((s) => s.label).join(", ")}`
            : `Indice seulement, sa fonction : ${h.jobHint}`,
    }));
    const what = ask.kind === "skill" ? `Compétence : ${ask.skill}` : `Langue parlée : ${ask.language}`;
    return {
      ...base,
      understood: what,
      people,
      text: people.length ? `${count(people.length, "personne", "personnes")}.` : "Personne dans le carnet, d'après ce qui est noté.",
      note:
        ask.kind === "skill"
          ? `${count(view.filled, "fiche a", "fiches ont")} une compétence notée : une absence ici n'est pas une absence de compétence. Disponibilité inconnue.`
          : "Seules les fiches où une langue est notée répondent.",
    };
  }

  const found = targetId ? [] : await searchNodes(db, ask.target);
  const graph = await pathGraph(db);
  const target = targetId ? (graph.nodes.get(targetId) ?? null) : found.length === 1 ? found[0]! : null;
  const understood = `Chemin vers ${target?.label ?? `« ${ask.target} »`}`;
  if (!target)
    return {
      ...base,
      understood,
      choices: found,
      text: found.length ? "Plusieurs noms correspondent : lequel ?" : "Aucune fiche ni organisation de ce nom.",
    };
  const paths = findPaths(graph.edges, ME, target.id).slice(0, SHOWN_PATHS);
  const label = (id: string) => (id === ME ? "Toi" : (graph.nodes.get(id)?.label ?? "?"));
  const onPaths = [...new Set(paths.flatMap((p) => p.nodes))].filter((id) => id !== ME);
  return {
    ...base,
    understood,
    people: onPaths.flatMap((id) => {
      const node = graph.nodes.get(id);
      return node?.kind === "person"
        ? [{ id, label: node.label, detail: id === target.id ? "La personne cherchée" : "Sur un chemin" }]
        : [];
    }),
    paths: paths.map((p) => ({ steps: p.nodes.map(label), viaOrganization: p.viaOrganization })),
    text: paths.length ? `${count(paths.length, "chemin connu", "chemins connus")}.` : `Aucun chemin connu jusqu'à ${target.label}.`,
    note: paths.length
      ? "Seuls les liens déclarés ou validés comptent. Une organisation commune n'est pas une connaissance."
      : "Seuls les liens déclarés ou validés comptent : il peut en exister un que le carnet ne connaît pas.",
  };
}
