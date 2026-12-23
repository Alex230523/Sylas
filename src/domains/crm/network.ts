import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { layoutNetwork, RING_RADIUS, sectorPath, type Sector } from "./network-layout";
import {
  circleLabel,
  circleOfTag,
  circleOfType,
  groupRank,
  LEVEL_LABEL,
  placedLevel,
  suggestProximity,
  UNKNOWN_LABEL,
  type Level,
  type Signals,
} from "./network-proximity";

/**
 * Communication V7, étape 09B (C10) : les données de « Mon réseau » et de la vue Relationnelle d'une fiche.
 *
 * - Deux cadrages, un même graphe : Alex au centre et ses cercles, ou une personne au centre avec ses liens connus
 *   (premier degré d'abord, le reste sur demande). Recentrer ne calcule aucune proximité entre deux tiers.
 * - Les liens montrés sont ceux qu'Alex a validés : une suggestion attend toujours, et l'appartenance à un même
 *   groupe ne crée aucun lien entre ses membres.
 * - La proximité est une suggestion explicable ; la couronne choisie par Alex l'emporte et ne touche à rien d'autre.
 */

export type NetworkNode = {
  id: string;
  kind: "me" | "person" | "mention";
  label: string;
  initials: string;
  x: number;
  y: number;
  level: Level | null;
  manual: boolean;
  /** Groupe privilégié (où la personne est placée), puis les autres. */
  groups: string[];
  families: string[];
  projects: string[];
  detail: string | null;
  lastMet: string | null;
  reasons: string[];
  missing: string[];
  suggestedLevel: Level | null;
};

export type NetworkEdge = { id: string; a: string; b: string; text: string; detail: string; ended: boolean };
export type NetworkZone = { key: string; label: string; count: number; path: string; labelX: number; labelY: number };
export type Importance = "majeur" | "habituel" | "peripherique";
export const DIMENSIONS = ["personnelle", "professionnelle", "actuelle"] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export type NetworkView = {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  zones: NetworkZone[];
  groups: { key: string; label: string; importance: Partial<Record<Dimension, Importance>> }[];
  projects: { id: string; label: string; color: string }[];
  /** Personnes sur la couronne extérieure ou sans données : comptées par groupe, listées sans être dessinées. */
  periphery: { id: string; label: string; level: Level | null; group: string }[];
  rings: { level: Level; radius: number; label: string }[];
};

const MAX_DRAWN = 150;
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

type PersonRow = {
  item_id: string;
  title: string;
  job_title: string | null;
  organization: string | null;
  important: boolean;
  tags: string[];
  context_id: string | null;
};

/** Les signaux et les groupes de chaque personne (lecture seule). */
async function collectSignals(db: Queryable, now: Date) {
  const [people, roles, links, exchanges, met, network, contexts] = await Promise.all([
    db.query<PersonRow>(
      `SELECT p.item_id, i.title, p.job_title, p.organization, p.important, p.tags, i.context_id
         FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state <> 'pending_delete'`,
    ),
    db.query<{ person_item_id: string; type_id: string; family: string; label: string; context_id: string | null }>(
      `SELECT r.person_item_id, r.type_id, t.family, t.label, r.context_id
         FROM crm_person_roles r JOIN crm_relation_types t ON t.id = r.type_id
        WHERE r.validation = 'validated' AND (r.ended_on IS NULL OR r.ended_on >= $1::date)`,
      [localDate(now)],
    ),
    db.query<{ person: string; context_id: string }>(
      `SELECT DISTINCT p.item_id AS person, i.context_id
         FROM crm_people p
         JOIN item_links l ON l.from_item_id = p.item_id OR l.to_item_id = p.item_id
         JOIN items i ON i.id = CASE WHEN l.from_item_id = p.item_id THEN l.to_item_id ELSE l.from_item_id END
        WHERE i.archived_at IS NULL AND i.context_id IS NOT NULL`,
    ),
    // Les invitations (« meeting ») et les notes ne sont pas des échanges.
    db.query<{
      person_item_id: string;
      days90: number;
      months12: number;
      mail_days: number;
      message_days: number;
      call_days: number;
      sent: boolean;
      received: boolean;
      first_at: Date | null;
      last_at: Date | null;
    }>(
      `SELECT person_item_id,
              count(DISTINCT (occurred_at AT TIME ZONE 'Europe/Brussels')::date) FILTER (WHERE occurred_at >= $1::timestamptz - interval '90 days')::int AS days90,
              count(DISTINCT date_trunc('month', occurred_at AT TIME ZONE 'Europe/Brussels')) FILTER (WHERE occurred_at >= $1::timestamptz - interval '365 days')::int AS months12,
              count(DISTINCT (occurred_at AT TIME ZONE 'Europe/Brussels')::date) FILTER (WHERE occurred_at >= $1::timestamptz - interval '90 days' AND kind IN ('mail_sent', 'mail_received'))::int AS mail_days,
              count(DISTINCT (occurred_at AT TIME ZONE 'Europe/Brussels')::date) FILTER (WHERE occurred_at >= $1::timestamptz - interval '90 days' AND kind = 'message')::int AS message_days,
              count(DISTINCT (occurred_at AT TIME ZONE 'Europe/Brussels')::date) FILTER (WHERE occurred_at >= $1::timestamptz - interval '90 days' AND kind = 'call')::int AS call_days,
              coalesce(bool_or(kind = 'mail_sent' AND occurred_at >= $1::timestamptz - interval '365 days'), false) AS sent,
              coalesce(bool_or(kind = 'mail_received' AND occurred_at >= $1::timestamptz - interval '365 days'), false) AS received,
              min(occurred_at) AS first_at, max(occurred_at) AS last_at
         FROM crm_interactions
        WHERE kind IN ('mail_received', 'mail_sent', 'call', 'message') AND occurred_at <= $1
        GROUP BY person_item_id`,
      [now],
    ),
    // Une rencontre notée et une présence sur place le même jour ne comptent qu'une fois.
    db.query<{ person: string; days: number; last_at: Date | null }>(
      `SELECT person, count(DISTINCT day) FILTER (WHERE at >= $1::timestamptz - interval '365 days')::int AS days, max(at) AS last_at FROM (
         SELECT ep.person_id AS person, e.occurred_at AS at, (e.occurred_at AT TIME ZONE 'Europe/Brussels')::date AS day
           FROM crm_encounters e JOIN crm_encounter_people ep ON ep.encounter_id = e.id WHERE e.occurred_at <= $1
         UNION ALL
         SELECT cp.person_item_id, cp.occurrence_start, (cp.occurrence_start AT TIME ZONE 'Europe/Brussels')::date
           FROM calendar_participants cp WHERE cp.met = 'met' AND cp.person_item_id IS NOT NULL AND cp.occurrence_start <= $1
       ) facts GROUP BY person`,
      [now],
    ),
    db.query<{ person_id: string; manual_level: Level | null; suggested_level: Level | null }>(
      `SELECT person_id, manual_level, suggested_level FROM crm_network_people`,
    ),
    listContexts(db),
  ]);
  const projects = new Map(contexts.filter(isProjectContext).map((c) => [c.id, c]));
  const byPerson = <T extends Record<string, unknown>>(rows: T[], key: keyof T) => {
    const map = new Map<string, T[]>();
    for (const r of rows) map.set(r[key] as string, [...(map.get(r[key] as string) ?? []), r]);
    return map;
  };
  const rolesOf = byPerson(roles.rows, "person_item_id");
  const linksOf = byPerson(links.rows, "person");
  const exchangeOf = new Map(exchanges.rows.map((r) => [r.person_item_id, r]));
  const metOf = new Map(met.rows.map((r) => [r.person, r]));
  const networkOf = new Map(network.rows.map((r) => [r.person_id, r]));

  return {
    projects,
    people: people.rows.map((p) => {
      const groups = new Set<string>();
      const families = new Set<string>();
      const declared: string[] = [];
      const personProjects = new Set<string>();
      for (const r of rolesOf.get(p.item_id) ?? []) {
        const circle = circleOfType(r.type_id, r.family);
        if (circle) groups.add(circle);
        families.add(r.family);
        if (!declared.includes(r.label)) declared.push(r.label);
        if (r.context_id && projects.has(r.context_id)) personProjects.add(r.context_id);
      }
      for (const tag of p.tags) {
        const circle = circleOfTag(tag);
        if (circle) groups.add(circle);
      }
      if (p.context_id && projects.has(p.context_id)) personProjects.add(p.context_id);
      for (const l of linksOf.get(p.item_id) ?? []) if (projects.has(l.context_id)) personProjects.add(l.context_id);
      for (const project of personProjects) groups.add(`projet:${project}`);
      const ex = exchangeOf.get(p.item_id);
      const m = metOf.get(p.item_id);
      const signals: Signals = {
        groups: [...groups],
        declared,
        important: p.important,
        exchangeDays90: ex?.days90 ?? 0,
        activeMonths12: ex?.months12 ?? 0,
        mailsSent: ex?.sent ?? false,
        mailsReceived: ex?.received ?? false,
        messageDays90: ex?.message_days ?? 0,
        mailDays90: ex?.mail_days ?? 0,
        callDays90: ex?.call_days ?? 0,
        metDays12: m?.days ?? 0,
        projects: personProjects.size,
        firstTrace: ex?.first_at ? localDate(ex.first_at) : null,
        lastExchange: ex?.last_at ? localDate(ex.last_at) : null,
      };
      const saved = networkOf.get(p.item_id);
      const suggestion = suggestProximity(signals, saved?.suggested_level ?? null);
      const manual = saved?.manual_level ?? null;
      const level = placedLevel(manual, suggestion.level);
      const sortedGroups = [...groups].sort((a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b));
      const reasons =
        manual && manual !== suggestion.level
          ? [
              `Placée à la main dans « ${LEVEL_LABEL[manual]} » ; la suggestion serait « ${suggestion.level ? LEVEL_LABEL[suggestion.level] : UNKNOWN_LABEL} ».`,
              ...suggestion.reasons,
            ]
          : suggestion.reasons;
      return {
        row: p,
        level,
        manual: manual !== null,
        suggestion,
        groups: sortedGroups,
        families: [...families],
        projects: [...personProjects],
        lastMet: m?.last_at ? localDate(m.last_at) : null,
        reasons,
      };
    }),
  };
}

/** Les liens validés entre personnes (et mentions), lus dans les deux sens à partir d'un seul enregistrement. */
async function validatedEdges(db: Queryable, among: ReadonlySet<string> | null, projects: ReadonlyMap<string, { label: string }>) {
  const rows = await db.query<{
    id: string;
    a: string;
    b: string;
    a_label: string;
    b_label: string;
    label: string;
    reverse_label: string | null;
    symmetric: boolean;
    context_id: string | null;
    started_on: string | null;
    ended_on: string | null;
    source: string;
  }>(
    `SELECT l.id, coalesce(l.from_person_id, l.from_mention_id) AS a, coalesce(l.to_person_id, l.to_mention_id) AS b,
            coalesce(fi.title, fm.label) AS a_label, coalesce(ti.title, tm.label) AS b_label,
            t.label, r.label AS reverse_label, t.is_symmetric AS symmetric, l.context_id, l.started_on::text, l.ended_on::text, l.source
       FROM crm_links l
       JOIN crm_relation_types t ON t.id = l.type_id
       LEFT JOIN crm_relation_types r ON r.id = t.reverse_id
       LEFT JOIN items fi ON fi.id = l.from_person_id LEFT JOIN crm_mentions fm ON fm.id = l.from_mention_id
       LEFT JOIN items ti ON ti.id = l.to_person_id LEFT JOIN crm_mentions tm ON tm.id = l.to_mention_id
      WHERE l.validation = 'validated'
        AND (fi.id IS NULL OR fi.archived_at IS NULL) AND (ti.id IS NULL OR ti.archived_at IS NULL)
     UNION ALL
     SELECT r.id, r.person_item_id, r.other_item_id, pi.title, oi.title, coalesce(r.label, r.kind), NULL, true, NULL, NULL, NULL, 'legacy'
       FROM crm_relationships r JOIN items pi ON pi.id = r.person_item_id JOIN items oi ON oi.id = r.other_item_id
      WHERE pi.archived_at IS NULL AND oi.archived_at IS NULL`,
  );
  return rows.rows
    .filter((r) => !among || (among.has(r.a) && among.has(r.b)))
    .map((r): NetworkEdge => {
      const text = r.symmetric
        ? `${r.a_label} et ${r.b_label} : ${r.label.toLowerCase()}`
        : `${r.a_label} est ${r.label.toLowerCase()} de ${r.b_label} · ${r.b_label} est ${(r.reverse_label ?? r.label).toLowerCase()} de ${r.a_label}`;
      const period =
        r.started_on || r.ended_on
          ? `${r.started_on ? `depuis ${r.started_on}` : ""}${r.ended_on ? ` jusqu'au ${r.ended_on}` : ""}`.trim()
          : null;
      const detail = [
        r.context_id ? `Projet : ${projects.get(r.context_id)?.label ?? r.context_id}` : null,
        period,
        `Source : ${r.source === "legacy" ? "relation notée" : r.source === "manual" ? "saisie par toi" : r.source}`,
      ]
        .filter(Boolean)
        .join(" · ");
      return { id: r.id, a: r.a, b: r.b, text, detail, ended: Boolean(r.ended_on) };
    });
}

async function groupImportance(db: Queryable) {
  const rows = await db.query<{ group_key: string; dimension: Dimension; importance: Importance }>(
    `SELECT group_key, dimension, importance FROM crm_network_groups`,
  );
  const map = new Map<string, Partial<Record<Dimension, Importance>>>();
  for (const r of rows.rows) map.set(r.group_key, { ...(map.get(r.group_key) ?? {}), [r.dimension]: r.importance });
  return map;
}

const nodeOf = (p: Awaited<ReturnType<typeof collectSignals>>["people"][number], x: number, y: number): NetworkNode => ({
  id: p.row.item_id,
  kind: "person",
  label: p.row.title,
  initials: initials(p.row.title),
  x,
  y,
  level: p.level,
  manual: p.manual,
  groups: p.groups,
  families: p.families,
  projects: p.projects,
  detail: [p.row.job_title, p.row.organization].filter(Boolean).join(" · ") || null,
  lastMet: p.lastMet,
  reasons: p.reasons,
  missing: p.suggestion.missing,
  suggestedLevel: p.suggestion.level,
});

/** « Mon réseau » : Alex au centre, couronnes 1 à 4 dessinées, la couronne 5 et « À préciser » comptées. */
export async function myNetwork(db: Queryable, now = new Date()): Promise<NetworkView> {
  const { people, projects } = await collectSignals(db, now);
  const projectLabels = new Map([...projects.values()].map((p) => [p.id, p.label]));
  const groupOf = (p: (typeof people)[number]) => p.groups[0] ?? "sans-cercle";
  const drawn = people
    .filter((p) => p.level !== null && p.level <= 4)
    .sort((a, b) => a.level! - b.level! || a.row.title.localeCompare(b.row.title, "fr"))
    .slice(0, MAX_DRAWN);
  const drawnIds = new Set(drawn.map((p) => p.row.item_id));
  const allGroups = [...new Set(people.flatMap((p) => (p.groups.length ? p.groups : ["sans-cercle"])))].sort(
    (a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b),
  );
  const { placed, sectors } = layoutNetwork(
    drawn.map((p) => ({ id: p.row.item_id, level: p.level!, group: groupOf(p), name: p.row.title })),
    allGroups,
  );
  const position = new Map(placed.map((p) => [p.id, p]));
  const nodes: NetworkNode[] = [
    {
      id: "moi",
      kind: "me",
      label: "Toi",
      initials: "A",
      x: 0,
      y: 0,
      level: null,
      manual: false,
      groups: [],
      families: [],
      projects: [],
      detail: null,
      lastMet: null,
      reasons: [],
      missing: [],
      suggestedLevel: null,
    },
    ...drawn.map((p) => nodeOf(p, position.get(p.row.item_id)!.x, position.get(p.row.item_id)!.y)),
  ];
  const importance = await groupImportance(db);
  return {
    nodes,
    edges: await validatedEdges(db, drawnIds, projects),
    zones: sectors.map((s: Sector) => {
      const middle = (s.start + s.end) / 2;
      return {
        key: s.group,
        label: circleLabel(s.group, projectLabels),
        count: s.count,
        path: sectorPath(s),
        labelX: Math.round((s.outer + 16) * Math.cos(middle)),
        labelY: Math.round((s.outer + 16) * Math.sin(middle)),
      };
    }),
    groups: allGroups.map((key) => ({ key, label: circleLabel(key, projectLabels), importance: importance.get(key) ?? {} })),
    projects: [...projects.values()].map((p) => ({ id: p.id, label: p.label, color: p.color })),
    periphery: people
      .filter((p) => !drawnIds.has(p.row.item_id))
      .map((p) => ({ id: p.row.item_id, label: p.row.title, level: p.level, group: groupOf(p) }))
      .sort((a, b) => (a.level ?? 6) - (b.level ?? 6) || a.label.localeCompare(b.label, "fr")),
    rings: ([1, 2, 3, 4, 5] as Level[]).map((level) => ({ level, radius: RING_RADIUS[level], label: LEVEL_LABEL[level] })),
  };
}

export type PersonNetwork = {
  center: NetworkNode;
  /** Les liens directs de la personne (premier degré), mentions comprises. */
  neighbours: NetworkNode[];
  edges: NetworkEdge[];
  /** Ce que la personne est pour Alex (rôles déclarés) et sa couronne dans « Mon réseau ». */
  forMe: { roles: string[]; level: Level | null; manual: boolean };
};

/**
 * La vue Relationnelle d'une fiche : la personne au centre, ses liens connus autour, Alex identifiable. La distance
 * se rapporte à la personne du centre (degrés), jamais à une intimité calculée entre deux tiers.
 */
export async function personNetwork(db: Queryable, personId: string, now = new Date()): Promise<PersonNetwork | null> {
  if (!z.uuid().safeParse(personId).success) return null;
  const { people, projects } = await collectSignals(db, now);
  const me = people.find((p) => p.row.item_id === personId);
  if (!me) return null;
  const edges = (await validatedEdges(db, null, projects)).filter((e) => e.a === personId || e.b === personId);
  const otherIds = [...new Set(edges.map((e) => (e.a === personId ? e.b : e.a)))];
  const mentions = await db.query<{ id: string; label: string }>(`SELECT id, label FROM crm_mentions WHERE id = ANY($1::uuid[])`, [
    otherIds,
  ]);
  const mentionLabel = new Map(mentions.rows.map((m) => [m.id, m.label]));
  const byId = new Map(people.map((p) => [p.row.item_id, p]));
  const neighbours = otherIds
    .map((id): NetworkNode | null => {
      const p = byId.get(id);
      if (p) return nodeOf(p, 0, 0);
      const label = mentionLabel.get(id);
      return label
        ? {
            id,
            kind: "mention",
            label,
            initials: initials(label),
            x: 0,
            y: 0,
            level: null,
            manual: false,
            groups: [],
            families: [],
            projects: [],
            detail: "Mention sans fiche",
            lastMet: null,
            reasons: [],
            missing: [],
            suggestedLevel: null,
          }
        : null;
    })
    .filter((n): n is NetworkNode => n !== null)
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
  // Premier degré sur un cercle autour du centre ; l'ordre alphabétique garde les positions d'une visite à l'autre.
  neighbours.forEach((n, i) => {
    const angle = -Math.PI / 2 + ((i + 0.5) / Math.max(1, neighbours.length)) * Math.PI * 2;
    n.x = Math.round(200 * Math.cos(angle));
    n.y = Math.round(200 * Math.sin(angle));
  });
  const roles = await db.query<{ label: string }>(
    `SELECT DISTINCT t.label FROM crm_person_roles r JOIN crm_relation_types t ON t.id = r.type_id
      WHERE r.person_item_id = $1 AND r.validation = 'validated' AND (r.ended_on IS NULL OR r.ended_on >= $2::date)`,
    [personId, localDate(now)],
  );
  return {
    center: nodeOf(me, 0, 0),
    neighbours,
    edges,
    forMe: { roles: roles.rows.map((r) => r.label), level: me.level, manual: me.manual },
  };
}

/** Les liens directs d'une personne, pour développer la vue d'une fiche sur demande (deuxième degré). */
export async function directLinks(db: Queryable, personId: string, now = new Date()) {
  const view = await personNetwork(db, personId, now);
  return view ? { neighbours: view.neighbours, edges: view.edges } : null;
}

// ── Choix d'Alex ─────────────────────────────────────────────────────────────────────────────

export const proximityInput = z.strictObject({
  personId: z.uuid(),
  /** 1 à 5 : couronne choisie ; null : revenir à la suggestion. */
  level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).nullable(),
});

/** Placer une personne sur une couronne (ou la rendre à la suggestion). Ne modifie aucun lien ni étiquette. */
export async function setProximity(db: Queryable, input: z.input<typeof proximityInput>, actor: Actor) {
  const data = proximityInput.parse(input);
  return withTransaction(db, async (client) => {
    const exists = await client.query(`SELECT 1 FROM crm_people WHERE item_id = $1 AND merged_into IS NULL`, [data.personId]);
    if (!exists.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    const previous =
      (
        await client.query<{ manual_level: Level | null }>(`SELECT manual_level FROM crm_network_people WHERE person_id = $1`, [
          data.personId,
        ])
      ).rows[0]?.manual_level ?? null;
    await client.query(
      `INSERT INTO crm_network_people (person_id, manual_level, manual_at) VALUES ($1, $2, CASE WHEN $2::smallint IS NULL THEN NULL ELSE now() END)
       ON CONFLICT (person_id) DO UPDATE SET manual_level = EXCLUDED.manual_level, manual_at = EXCLUDED.manual_at`,
      [data.personId, data.level],
    );
    await emitEvent(client, {
      type: "crm.network_changed",
      actor,
      payload: { what: data.level === null ? "proximity_reset" : "proximity_set" },
    });
    return { previous, level: data.level };
  });
}

export const groupImportanceInput = z.strictObject({
  group: z.string().regex(/^[a-z0-9:-]{2,80}$/),
  dimension: z.enum(DIMENSIONS),
  importance: z.enum(["majeur", "habituel", "peripherique"]).nullable(),
});

/** L'importance d'un groupe pour Alex, dimension par dimension, indépendante du volume d'échanges. */
export async function setGroupImportance(db: Queryable, input: z.input<typeof groupImportanceInput>, actor: Actor) {
  const data = groupImportanceInput.parse(input);
  return withTransaction(db, async (client) => {
    if (data.importance === null)
      await client.query(`DELETE FROM crm_network_groups WHERE group_key = $1 AND dimension = $2`, [data.group, data.dimension]);
    else
      await client.query(
        `INSERT INTO crm_network_groups (group_key, dimension, importance) VALUES ($1, $2, $3)
         ON CONFLICT (group_key, dimension) DO UPDATE SET importance = EXCLUDED.importance, updated_at = now()`,
        [data.group, data.dimension, data.importance],
      );
    await emitEvent(client, { type: "crm.network_changed", actor, payload: { what: "group_importance" } });
    return { ok: true };
  });
}

/**
 * Retenir la suggestion du jour (zone de stabilité) : appelé par l'automatisation « Proximité du réseau ». Une
 * couronne choisie par Alex n'est pas touchée.
 */
export async function refreshSuggestions(db: Queryable, actor: Actor, now = new Date(), options: { dryRun?: boolean } = {}) {
  const { people } = await collectSignals(db, now);
  let changed = 0;
  for (const p of people) {
    if (p.suggestion.level === null) continue;
    const saved = await db.query<{ suggested_level: Level | null }>(`SELECT suggested_level FROM crm_network_people WHERE person_id = $1`, [
      p.row.item_id,
    ]);
    if (saved.rows[0]?.suggested_level === p.suggestion.level) continue;
    changed += 1;
    if (options.dryRun) continue;
    await db.query(
      `INSERT INTO crm_network_people (person_id, suggested_level, suggested_score, suggested_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (person_id) DO UPDATE SET suggested_level = EXCLUDED.suggested_level, suggested_score = EXCLUDED.suggested_score,
                                             suggested_at = EXCLUDED.suggested_at`,
      [p.row.item_id, p.suggestion.level, p.suggestion.score, now],
    );
  }
  if (changed && !options.dryRun) await emitEvent(db, { type: "crm.network_changed", actor, payload: { what: "suggestions" } });
  return { changed };
}
