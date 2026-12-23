import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import type { Queryable } from "../../lib/db";
import { knownLinks, periodText } from "./known-links";

/**
 * Communication V7, étape 09C (C11) : « Qui connaît qui ». Les chemins connus entre deux personnes, ou entre une
 * personne et une organisation, à partir des seuls liens validés.
 *
 * - Un chemin de connaissances (liens entre personnes) passe toujours avant un chemin par une organisation
 *   commune : avoir le même employeur ne dit pas que deux personnes se connaissent, et l'écran l'écrit.
 * - Alex n'est jamais un intermédiaire (tout le carnet se relierait par lui) ; il peut être le point de départ.
 * - Sans chemin établi : « Aucun chemin connu », jamais une supposition.
 */

export const ME = "moi";
export type PathNode = { id: string; kind: "me" | "person" | "mention" | "organization"; label: string };
export type PathEdge = { id: string; a: string; b: string; via: "lien" | "organisation"; text: string; detail: string; ended: boolean };
export type KnownPath = { nodes: string[]; edges: PathEdge[]; viaOrganization: boolean };

const MAX_STEPS = 6;
const MAX_PATHS = 5;
const BUDGET = 20_000;

/** Chemins simples (sans cycle), du plus court au plus long, au plus deux étapes de plus que le plus court. */
function shortest(edges: readonly PathEdge[], from: string, to: string, limit: number): PathEdge[][] {
  const next = new Map<string, PathEdge[]>();
  // Une seule arête par paire suffit pour le trajet : la première (en cours avant terminée).
  const pairs = new Set<string>();
  for (const e of [...edges].sort((x, y) => Number(x.ended) - Number(y.ended))) {
    const key = [e.a, e.b].sort().join("|");
    if (pairs.has(key)) continue;
    pairs.add(key);
    next.set(e.a, [...(next.get(e.a) ?? []), e]);
    next.set(e.b, [...(next.get(e.b) ?? []), e]);
  }
  const other = (e: PathEdge, id: string) => (e.a === id ? e.b : e.a);
  // Distance de chaque nœud à l'arrivée : on n'explore que ce qui peut encore y mener.
  const distance = new Map([[to, 0]]);
  for (const queue = [to]; queue.length;) {
    const id = queue.shift()!;
    for (const e of next.get(id) ?? []) {
      const n = other(e, id);
      if ((n === ME && n !== from) || distance.has(n)) continue;
      distance.set(n, distance.get(id)! + 1);
      queue.push(n);
    }
  }
  const best = distance.get(from);
  if (best === undefined || best > MAX_STEPS) return [];
  const found: PathEdge[][] = [];
  let budget = BUDGET;
  for (let length = best; length <= Math.min(best + 2, MAX_STEPS) && found.length < limit; length++) {
    const walk = (id: string, path: PathEdge[], seen: Set<string>) => {
      if (found.length >= limit || --budget < 0) return;
      if (id === to) {
        if (path.length === length) found.push(path);
        return;
      }
      for (const e of next.get(id) ?? []) {
        const n = other(e, id);
        if (seen.has(n) || (n === ME && n !== to)) continue;
        if (path.length + 1 + (distance.get(n) ?? Infinity) > length) continue;
        walk(n, [...path, e], new Set([...seen, n]));
      }
    };
    walk(from, [], new Set([from]));
  }
  return found;
}

export function findPaths(edges: readonly PathEdge[], from: string, to: string): KnownPath[] {
  if (from === to) return [];
  const describe = (path: PathEdge[]): KnownPath => {
    const nodes = [from];
    for (const e of path) nodes.push(e.a === nodes.at(-1) ? e.b : e.a);
    return { nodes, edges: path, viaOrganization: path.some((e) => e.via === "organisation") };
  };
  const byLinks = shortest(
    edges.filter((e) => e.via === "lien"),
    from,
    to,
    MAX_PATHS,
  ).map(describe);
  const seen = new Set(byLinks.map((p) => p.nodes.join(">")));
  const all = shortest(edges, from, to, MAX_PATHS * 2)
    .map(describe)
    .filter((p) => !seen.has(p.nodes.join(">")));
  return [...byLinks, ...all].slice(0, MAX_PATHS);
}

/** Tout ce qui relie : liens validés, affiliations confirmées, et ce que les gens sont pour Alex. */
export async function pathGraph(db: Queryable): Promise<{ nodes: Map<string, PathNode>; edges: PathEdge[] }> {
  const projects = new Map((await listContexts(db)).filter(isProjectContext).map((c) => [c.id, c]));
  const links = await knownLinks(db, projects);
  const affiliations = await db.query<{
    id: string;
    person: string;
    person_label: string;
    org: string;
    org_label: string;
    role: string | null;
    status: string;
    started_on: string | null;
    ended_on: string | null;
  }>(
    `SELECT a.id, a.person_item_id AS person, pi.title AS person_label, a.organization_item_id AS org, oi.title AS org_label, a.role,
            a.status, a.started_on::text, a.ended_on::text
       FROM crm_affiliations a JOIN items pi ON pi.id = a.person_item_id JOIN items oi ON oi.id = a.organization_item_id
      WHERE a.validation = 'validated' AND a.status <> 'unconfirmed' AND pi.archived_at IS NULL AND oi.archived_at IS NULL
      ORDER BY a.id`,
  );
  // Pour Alex : un rôle déclaré ou une rencontre confirmée. Un mail reçu ne suffit pas à « connaître » quelqu'un.
  const mine = await db.query<{ person: string; label: string; roles: string[] | null; ended: boolean; met: string | null }>(
    `SELECT p.item_id AS person, i.title AS label, r.roles, coalesce(r.ended, false) AS ended, e.met
       FROM crm_people p JOIN items i ON i.id = p.item_id
       LEFT JOIN LATERAL (
         SELECT array_agg(DISTINCT t.label ORDER BY t.label) AS roles, bool_and(x.ended_on IS NOT NULL) AS ended
           FROM crm_person_roles x JOIN crm_relation_types t ON t.id = x.type_id
          WHERE x.person_item_id = p.item_id AND x.validation = 'validated') r ON true
       LEFT JOIN LATERAL (
         SELECT max(m.occurred_at)::date::text AS met FROM crm_encounters m JOIN crm_encounter_people ep ON ep.encounter_id = m.id
          WHERE ep.person_id = p.item_id) e ON true
      WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND (r.roles IS NOT NULL OR e.met IS NOT NULL)
      ORDER BY i.title`,
  );
  const nodes = new Map<string, PathNode>([[ME, { id: ME, kind: "me", label: "Toi" }]]);
  const edges: PathEdge[] = [];
  for (const l of links) {
    nodes.set(l.a, { id: l.a, kind: l.aKind, label: l.aLabel });
    nodes.set(l.b, { id: l.b, kind: l.bKind, label: l.bLabel });
    edges.push({ id: l.id, a: l.a, b: l.b, via: "lien", text: l.text, detail: l.detail, ended: Boolean(l.endedOn) });
  }
  for (const a of affiliations.rows) {
    nodes.set(a.person, { id: a.person, kind: "person", label: a.person_label });
    nodes.set(a.org, { id: a.org, kind: "organization", label: a.org_label });
    const past = a.status === "past" || Boolean(a.ended_on);
    edges.push({
      id: a.id,
      a: a.person,
      b: a.org,
      via: "organisation",
      text: `${a.person_label} ${past ? "a fait partie de" : "fait partie de"} ${a.org_label}${a.role ? ` (${a.role})` : ""}`,
      detail: `${periodText(a.started_on, a.ended_on) ?? "période inconnue"} · Source : affiliation de la fiche`,
      ended: past,
    });
  }
  for (const m of mine.rows) {
    nodes.set(m.person, { id: m.person, kind: "person", label: m.label });
    edges.push({
      id: `moi-${m.person}`,
      a: ME,
      b: m.person,
      via: "lien",
      text: m.roles ? `${m.label} est pour toi : ${m.roles.join(", ").toLowerCase()}` : `Tu as rencontré ${m.label}`,
      detail: m.met
        ? `Dernière rencontre notée : ${m.met}${m.roles ? " · Source : rôle déclaré" : ""}`
        : "Source : rôle déclaré · aucune rencontre notée",
      ended: m.ended && !m.met,
    });
  }
  return { nodes, edges };
}

/** Une fiche, une mention ou une organisation, pour choisir les extrémités d'un trajet. */
export async function searchNodes(db: Queryable, q: string, organizations = true): Promise<PathNode[]> {
  const words = q
    .trim()
    .toLowerCase()
    .replace(/[\\%_]/g, "\\$&");
  if (words.length < 2) return [];
  const rows = await db.query<PathNode>(
    `SELECT id, kind, label FROM (
       SELECT i.id, 'person' AS kind, i.title AS label FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.merged_into IS NULL
       UNION ALL SELECT id, 'mention', label FROM crm_mentions WHERE person_item_id IS NULL
       UNION ALL SELECT i.id, 'organization', i.title FROM crm_organizations o JOIN items i ON i.id = o.item_id
        WHERE i.archived_at IS NULL AND $2) n
      WHERE f_unaccent(lower(label)) LIKE '%' || f_unaccent($1) || '%' ORDER BY lower(label), id LIMIT 10`,
    [words, organizations],
  );
  return rows.rows;
}

/** Une extrémité de trajet, même si rien ne la relie encore ; null si elle n'existe pas (ou plus). */
export async function pathNode(db: Queryable, id: string): Promise<PathNode | null> {
  if (id === ME) return { id: ME, kind: "me", label: "Toi" };
  const rows = await db.query<PathNode>(
    `SELECT i.id, 'person' AS kind, i.title AS label FROM crm_people p JOIN items i ON i.id = p.item_id
      WHERE i.id = $1 AND i.archived_at IS NULL AND p.merged_into IS NULL
     UNION ALL SELECT id, 'mention', label FROM crm_mentions WHERE id = $1 AND person_item_id IS NULL
     UNION ALL SELECT i.id, 'organization', i.title FROM crm_organizations o JOIN items i ON i.id = o.item_id
      WHERE i.id = $1 AND i.archived_at IS NULL`,
    [id],
  );
  return rows.rows[0] ?? null;
}
