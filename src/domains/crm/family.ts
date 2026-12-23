import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import type { Queryable } from "../../lib/db";
import { knownLinks, periodText, type KnownLink } from "./known-links";

/**
 * Communication V7, étape 09C (C11) : l'arbre généalogique d'une personne, fiche ou mention. Uniquement les liens
 * déclarés : une filiation n'est jamais tirée d'un couple, un parent manquant n'est jamais inventé, une date inconnue
 * reste inconnue. Plusieurs parents, unions passées et familles recomposées ; une personne n'apparaît qu'une fois,
 * même si plusieurs branches mènent à elle.
 */

export type FamilyNode = {
  id: string;
  kind: "person" | "mention";
  label: string;
  /** 0 : la génération de la personne au centre ; -1 : ses parents ; 1 : ses enfants. */
  generation: number;
  birthYear: number | null;
  x: number;
  y: number;
};
export type FamilyEdge = {
  id: string;
  kind: "filiation" | "union" | "fratrie" | "autre";
  /** Filiation : a est l'aîné. */
  a: string;
  b: string;
  text: string;
  detail: string;
  ended: boolean;
};
export type FamilyTree = { rootId: string; nodes: FamilyNode[]; edges: FamilyEdge[]; truncated: boolean; width: number; height: number };

const MAX_NODES = 80;
const MAX_GENERATIONS = 4;
const COLUMN = 170;
const ROW = 130;

/** Écart de génération de `from` vers `to` pour « from est [type] de to » ; absent : pas un lien de famille. */
const STEP: Record<string, { down: number; kind: FamilyEdge["kind"] }> = {
  parent: { down: 1, kind: "filiation" },
  enfant: { down: -1, kind: "filiation" },
  "grand-parent": { down: 2, kind: "autre" },
  "petit-enfant": { down: -2, kind: "autre" },
  "oncle-tante": { down: 1, kind: "autre" },
  "neveu-niece": { down: -1, kind: "autre" },
  "frere-soeur": { down: 0, kind: "fratrie" },
  cousin: { down: 0, kind: "autre" },
  "partenaire-vie": { down: 0, kind: "union" },
};

/** Un lien de sang ne prend pas fin : l'écran propose de le retirer s'il est faux, jamais de le « terminer ». */
export function isBloodLink(typeId: string | null): boolean {
  return typeId !== null && typeId in STEP && STEP[typeId]!.kind !== "union";
}

export type FamilyLink = Pick<
  KnownLink,
  "id" | "a" | "b" | "aLabel" | "bLabel" | "aKind" | "bKind" | "typeId" | "startedOn" | "endedOn" | "text"
>;

export function buildFamily(
  links: readonly FamilyLink[],
  root: { id: string; label: string; kind: "person" | "mention" },
  birthYears: ReadonlyMap<string, number> = new Map(),
): FamilyTree {
  const family = links.filter((l) => l.typeId && STEP[l.typeId]);
  const near = new Map<string, FamilyLink[]>();
  for (const l of family) {
    near.set(l.a, [...(near.get(l.a) ?? []), l]);
    near.set(l.b, [...(near.get(l.b) ?? []), l]);
  }
  const placed = new Map<string, FamilyNode>();
  const add = (id: string, label: string, kind: "person" | "mention", generation: number) =>
    placed.set(id, { id, label, kind, generation, birthYear: birthYears.get(id) ?? null, x: 0, y: 0 });
  add(root.id, root.label, root.kind, 0);
  let truncated = false;
  // `inLaw` : entré dans l'arbre par une union. On suit ses enfants (famille recomposée), pas ses propres parents :
  // sa lignée se lit en centrant l'arbre sur lui.
  const queue: { id: string; inLaw: boolean }[] = [{ id: root.id, inLaw: false }];
  while (queue.length) {
    const { id, inLaw } = queue.shift()!;
    const generation = placed.get(id)!.generation;
    for (const l of near.get(id) ?? []) {
      const step = STEP[l.typeId!]!;
      const isA = l.a === id;
      const down = isA ? step.down : -step.down;
      const other = isA ? { id: l.b, label: l.bLabel, kind: l.bKind } : { id: l.a, label: l.aLabel, kind: l.aKind };
      if (placed.has(other.id) || (inLaw && !(step.kind === "filiation" && down === 1))) continue;
      if (placed.size >= MAX_NODES || Math.abs(generation + down) > MAX_GENERATIONS) {
        truncated = true;
        continue;
      }
      add(other.id, other.label, other.kind, generation + down);
      queue.push({ id: other.id, inLaw: step.kind === "union" });
    }
  }
  const edges: FamilyEdge[] = family
    .filter((l) => placed.has(l.a) && placed.has(l.b))
    .map((l) => {
      const step = STEP[l.typeId!]!;
      const flip = step.kind === "filiation" && step.down < 0;
      return {
        id: l.id,
        kind: step.kind,
        a: flip ? l.b : l.a,
        b: flip ? l.a : l.b,
        text: l.text,
        detail: periodText(l.startedOn, l.endedOn) ?? (step.kind === "union" ? "dates inconnues" : ""),
        ended: Boolean(l.endedOn),
      };
    });
  layout([...placed.values()], edges);
  const xs = [...placed.values()].map((n) => n.x);
  const ys = [...placed.values()].map((n) => n.y);
  return {
    rootId: root.id,
    nodes: [...placed.values()].sort((a, b) => a.generation - b.generation || a.x - b.x),
    edges,
    truncated,
    width: Math.max(...xs) + COLUMN / 2,
    height: Math.max(...ys) + ROW / 2,
  };
}

/** Une rangée par génération ; dans la rangée, chacun près de ses proches déjà posés, conjoints côte à côte. */
function layout(nodes: FamilyNode[], edges: readonly FamilyEdge[]) {
  const rows = new Map<number, FamilyNode[]>();
  for (const n of nodes) rows.set(n.generation, [...(rows.get(n.generation) ?? []), n]);
  const top = Math.min(...rows.keys());
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const position = new Map<string, number>();
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  // Du centre vers l'extérieur : la génération de départ, puis celles d'au-dessus et d'en dessous.
  for (const generation of [...rows.keys()].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)) {
    const row = rows.get(generation)!;
    const anchor = (n: FamilyNode) => {
      const known = edges
        .filter((e) => e.a === n.id || e.b === n.id)
        .map((e) => position.get(e.a === n.id ? e.b : e.a))
        .filter((x): x is number => x !== undefined);
      return known.length ? mean(known) : null;
    };
    const anchors = new Map(row.map((n) => [n.id, anchor(n)]));
    row.sort(
      (a, b) =>
        (anchors.get(a.id) ?? 1e6) - (anchors.get(b.id) ?? 1e6) ||
        (a.birthYear ?? 9999) - (b.birthYear ?? 9999) ||
        a.label.localeCompare(b.label, "fr"),
    );
    // Un conjoint suit directement la personne à laquelle il est uni.
    const ordered: FamilyNode[] = [];
    for (const n of row) {
      if (ordered.includes(n)) continue;
      ordered.push(n);
      for (const e of edges) {
        if (e.kind !== "union" || (e.a !== n.id && e.b !== n.id)) continue;
        const mate = byId.get(e.a === n.id ? e.b : e.a);
        if (mate && mate.generation === generation && !ordered.includes(mate)) ordered.push(mate);
      }
    }
    const targets = ordered.map((n) => anchors.get(n.id)).filter((x): x is number => x !== null && x !== undefined);
    const start = (targets.length ? mean(targets) : 0) - ((ordered.length - 1) * COLUMN) / 2;
    ordered.forEach((n, i) => position.set(n.id, start + i * COLUMN));
  }
  const left = Math.min(...position.values());
  for (const n of nodes) {
    n.x = Math.round(position.get(n.id)! - left + COLUMN / 2);
    n.y = (n.generation - top) * ROW + ROW / 2;
  }
}

/** L'arbre autour d'une fiche ou d'une mention ; null si elle n'existe pas (ou plus). */
export async function familyTree(db: Queryable, id: string): Promise<FamilyTree | null> {
  const root = (
    await db.query<{ label: string; kind: "person" | "mention" }>(
      `SELECT i.title AS label, 'person' AS kind FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND i.archived_at IS NULL AND p.merged_into IS NULL
       UNION ALL SELECT label, 'mention' FROM crm_mentions WHERE id = $1 AND person_item_id IS NULL`,
      [id],
    )
  ).rows[0];
  if (!root) return null;
  const projects = new Map((await listContexts(db)).filter(isProjectContext).map((c) => [c.id, c]));
  const years = await db.query<{ item_id: string; birth_year: number }>(
    `SELECT item_id, birth_year FROM crm_people WHERE birth_year IS NOT NULL`,
  );
  return buildFamily(await knownLinks(db, projects), { id, ...root }, new Map(years.rows.map((r) => [r.item_id, r.birth_year])));
}

/** « Parents », « Enfants »… : le nom d'une génération vue de la personne au centre. */
export function generationLabel(generation: number): string {
  if (generation === 0) return "Même génération";
  if (generation === -1) return "Parents, oncles et tantes";
  if (generation === -2) return "Grands-parents";
  if (generation === 1) return "Enfants, neveux et nièces";
  if (generation === 2) return "Petits-enfants";
  return generation < 0 ? `${-generation} générations au-dessus` : `${generation} générations en dessous`;
}
