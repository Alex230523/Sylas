import type { Conversation } from "./inbox";

/** Trier et regrouper la liste des conversations (Communication V7, MSG5, étape 15B). Pur. */
export const SORTS = ["recent", "ancien", "nom", "projet", "categorie", "echeance"] as const;
export type Sort = (typeof SORTS)[number];
export const SORT_LABELS: Record<Sort, string> = {
  recent: "Plus récentes",
  ancien: "Plus anciennes",
  nom: "Nom",
  projet: "Projet",
  categorie: "Catégorie",
  echeance: "Échéance",
};
export const GROUPINGS = ["aucun", "projet", "categorie", "canal"] as const;
export type Grouping = (typeof GROUPINGS)[number];
export const GROUPING_LABELS: Record<Grouping, string> = {
  aucun: "Sans regrouper",
  projet: "Par projet",
  categorie: "Par catégorie",
  canal: "Par canal",
};

export type Section = { key: string; label: string; rows: Conversation[] };
type Labels = ReadonlyMap<string, string>;

/** L'étiquette principale : le projet principal, ou la première catégorie par ordre alphabétique. */
const projectOf = (r: Conversation) => r.context ?? "";
export const categoriesOf = (r: Conversation, labels: Labels) =>
  (r.categories ?? []).map((id) => labels.get(id) ?? id).sort((a, b) => a.localeCompare(b, "fr"));

/** Les vides en dernier, dans les deux tris par étiquette. */
const byLabel = (a: string, b: string) => Number(!a) - Number(!b) || a.localeCompare(b, "fr", { sensitivity: "base", numeric: true });

export function sortConversations(rows: readonly Conversation[], sort: Sort, categories: Labels): Conversation[] {
  const compare: Record<Sort, (a: Conversation, b: Conversation) => number> = {
    recent: () => 0,
    ancien: (a, b) => a.received - b.received,
    nom: (a, b) => byLabel(a.person || a.sender, b.person || b.sender),
    projet: (a, b) => byLabel(projectOf(a), projectOf(b)),
    categorie: (a, b) => byLabel(categoriesOf(a, categories)[0] ?? "", categoriesOf(b, categories)[0] ?? ""),
    echeance: (a, b) => (a.due ?? "9999-12-32").localeCompare(b.due ?? "9999-12-32"),
  };
  return [...rows].sort(
    (a, b) =>
      // Les épinglées restent en tête, quel que soit l'ordre choisi ; à égalité, la plus récente d'abord.
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || compare[sort](a, b) || b.received - a.received || a.key.localeCompare(b.key),
  );
}

/** Une conversation n'est que dans une section, sa principale : aucune n'est comptée deux fois. */
export function groupConversations(rows: readonly Conversation[], by: Grouping, categories: Labels): Section[] {
  if (by === "aucun") return [{ key: "tout", label: "", rows: [...rows] }];
  const none = { projet: "Sans projet", categorie: "Sans catégorie", canal: "Autre" }[by];
  const of = (r: Conversation) => (by === "canal" ? r.channel : by === "projet" ? projectOf(r) : (categoriesOf(r, categories)[0] ?? ""));
  const sections = new Map<string, Conversation[]>();
  for (const row of rows) sections.set(of(row), [...(sections.get(of(row)) ?? []), row]);
  return [...sections]
    .sort(([a], [b]) => byLabel(a, b))
    .map(([label, list]) => ({ key: `${by}/${label}`, label: label || none, rows: list }));
}
