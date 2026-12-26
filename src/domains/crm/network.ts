import { z } from "zod";
import { photosOf } from "./photos";
import type { Actor } from "../../lib/audit/audit";
import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { knownLinks } from "./known-links";
import { boundedPlace, layoutNetwork, MAP_LIMIT, RING_RADIUS, sectorPath, type Point, type Sector } from "./network-layout";
import {
  circleLabel,
  circleOfTag,
  circleOfType,
  groupRank,
  isListGroup,
  LEVEL_LABEL,
  listGroupKey,
  orderGroups,
  organizationGroupKey,
  placedLevel,
  PLACEMENT_QUESTIONS,
  placementQuestion,
  suggestProximity,
  UNKNOWN_LABEL,
  type Level,
  type PlacementQuestion,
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
  /** Adresse de sa photo, si elle en a une. */
  photo?: string | null;
  x: number;
  y: number;
  level: Level | null;
  manual: boolean;
  /** Bulle déplacée ou figée par Alex : sa place à l'écran ne dit alors plus rien de sa couronne. */
  moved?: boolean;
  /** Groupe privilégié (où la personne est placée), puis les autres. */
  groups: string[];
  /** Le groupe principal choisi par Alex, s'il en fait encore partie. */
  mainGroup?: string | null;
  families: string[];
  projects: string[];
  /** Organisations en cours, d'après sa fiche. */
  organizations?: { id: string; label: string }[];
  /** Jours depuis le dernier échange ou la dernière rencontre confirmée ; null : aucun connu. */
  contactDays?: number | null;
  detail: string | null;
  lastMet: string | null;
  reasons: string[];
  missing: string[];
  suggestedLevel: Level | null;
};

/** Ce que les filtres de la carte lisent, pour une bulle comme pour une personne hors de la carte. */
export type NetworkFacets = Pick<NetworkNode, "label" | "groups" | "families" | "projects" | "organizations" | "contactDays">;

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
  periphery: ({ id: string; label: string; level: Level | null; group: string } & NetworkFacets)[];
  rings: { level: Level; radius: number; label: string }[];
  /** Les groupes d'Alex, même vides, et ses autres listes manuelles, à montrer sur la carte s'il veut (16E). */
  circles: NetworkCircle[];
  otherLists: { id: string; name: string; count: number }[];
  /** Organisations d'au moins une personne (16F). */
  organizations: NetworkOrganization[];
  /** Trois questions au plus sur des places (16C). */
  questions: { personId: string; question: PlacementQuestion; level: Level; text: string }[];
};

/** Un groupe d'Alex et ses membres ; `shown` : dessiné sur la carte (couronnes 1 à 4). */
export type NetworkCircle = { key: string; listId: string; name: string; members: { id: string; label: string; shown: boolean }[] };

/** Une organisation et ses membres d'après les fiches ; `onNetwork` : montrée comme un groupe. */
export type NetworkOrganization = { id: string; name: string; onNetwork: boolean; members: NetworkCircle["members"] };

const MAX_DRAWN = 150;
const MAX_QUESTIONS = 3;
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

type PlaceRow = { map_x: number | null; map_y: number | null };
const placeOf = (row: PlaceRow | undefined): Point | null =>
  row && row.map_x !== null && row.map_y !== null ? { x: row.map_x, y: row.map_y } : null;

/** Les signaux et les groupes de chaque personne (lecture seule). */
const daysSince = (today: number, dates: (Date | null | undefined)[]) =>
  Math.min(...dates.flatMap((d) => (d ? [Math.round((today - Date.parse(localDate(d))) / 86_400_000)] : [])));

async function collectSignals(db: Queryable, now: Date) {
  const [people, roles, links, exchanges, met, network, contexts, lists, organizations] = await Promise.all([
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
    db.query<{
      person_id: string;
      manual_level: Level | null;
      suggested_level: Level | null;
      map_x: number | null;
      map_y: number | null;
      questions_closed: string[];
      main_group: string | null;
    }>(`SELECT person_id, manual_level, suggested_level, map_x, map_y, questions_closed, main_group FROM crm_network_people`),
    listContexts(db),
    db.query<{ id: string; name: string; on_network: boolean; members: string[] }>(
      `SELECT l.id, l.name, l.on_network, coalesce(array_agg(m.person_id) FILTER (WHERE m.person_id IS NOT NULL), '{}') AS members
         FROM crm_lists l LEFT JOIN crm_list_members m ON m.list_id = l.id
        WHERE l.kind = 'manual' GROUP BY l.id ORDER BY lower(l.name), l.id`,
    ),
    // Comme le filtre « Organisation » de l'annuaire : le champ de la fiche ou une affiliation en cours.
    db.query<{ id: string; name: string; on_network: boolean; members: string[] }>(
      `SELECT o.item_id AS id, i.title AS name, o.on_network, array_agg(m.person) AS members
         FROM crm_organizations o JOIN items i ON i.id = o.item_id
         JOIN (SELECT from_item_id AS person, to_item_id AS org FROM item_links WHERE relation = 'member_of'
               UNION
               SELECT person_item_id, organization_item_id FROM crm_affiliations WHERE status = 'current' AND validation = 'validated') m
           ON m.org = o.item_id
        WHERE i.archived_at IS NULL GROUP BY o.item_id, i.title, o.on_network ORDER BY lower(i.title), o.item_id`,
    ),
  ]);
  const photos = await photosOf(
    db,
    people.rows.map((p) => p.item_id),
  );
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
  const circles = lists.rows.filter((l) => l.on_network);
  const circlesOf = new Map<string, string[]>();
  for (const l of circles) for (const m of l.members) circlesOf.set(m, [...(circlesOf.get(m) ?? []), listGroupKey(l.id)]);

  const organizationsOf = new Map<string, { id: string; label: string }[]>();
  for (const o of organizations.rows)
    for (const m of o.members) {
      organizationsOf.set(m, [...(organizationsOf.get(m) ?? []), { id: o.id, label: o.name }]);
      if (o.on_network) circlesOf.set(m, [...(circlesOf.get(m) ?? []), organizationGroupKey(o.id)]);
    }
  const today = Date.parse(localDate(now));

  return {
    projects,
    lists: lists.rows,
    organizations: organizations.rows,
    circleNames: new Map([
      ...circles.map((l) => [listGroupKey(l.id), l.name] as const),
      ...organizations.rows.filter((o) => o.on_network).map((o) => [organizationGroupKey(o.id), o.name] as const),
    ]),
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
        // Les cercles déclarés seulement : entrer dans un groupe d'Alex ne change aucune proximité.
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
      const allGroups = [...groups, ...(circlesOf.get(p.item_id) ?? [])];
      const mainGroup = saved?.main_group && allGroups.includes(saved.main_group) ? saved.main_group : null;
      const reasons =
        manual && manual !== suggestion.level
          ? [
              `Placée à la main dans « ${LEVEL_LABEL[manual]} » ; la suggestion serait « ${suggestion.level ? LEVEL_LABEL[suggestion.level] : UNKNOWN_LABEL} ».`,
              ...suggestion.reasons,
            ]
          : suggestion.reasons;
      return {
        row: p,
        photo: photos.get(p.item_id) ?? null,
        level,
        manual: manual !== null,
        place: placeOf(saved),
        question: placementQuestion(signals, suggestion.level, manual !== null, saved?.questions_closed ?? []),
        suggestion,
        groups: orderGroups(allGroups, mainGroup),
        mainGroup,
        families: [...families],
        projects: [...personProjects],
        organizations: organizationsOf.get(p.item_id) ?? [],
        contactDays: ex?.last_at || m?.last_at ? daysSince(today, [ex?.last_at, m?.last_at]) : null,
        lastMet: m?.last_at ? localDate(m.last_at) : null,
        reasons,
      };
    }),
  };
}

/** Les liens validés, limités à certaines personnes (ou tous). */
async function validatedEdges(
  db: Queryable,
  among: ReadonlySet<string> | null,
  projects: ReadonlyMap<string, { label: string }>,
): Promise<NetworkEdge[]> {
  return (await knownLinks(db, projects))
    .filter((l) => !among || (among.has(l.a) && among.has(l.b)))
    .map((l) => ({ id: l.id, a: l.a, b: l.b, text: l.text, detail: l.detail, ended: Boolean(l.endedOn) }));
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
  photo: p.photo,
  x,
  y,
  level: p.level,
  manual: p.manual,
  groups: p.groups,
  mainGroup: p.mainGroup,
  families: p.families,
  projects: p.projects,
  organizations: p.organizations,
  contactDays: p.contactDays,
  detail: [p.row.job_title, p.row.organization].filter(Boolean).join(" · ") || null,
  lastMet: p.lastMet,
  reasons: p.reasons,
  missing: p.suggestion.missing,
  suggestedLevel: p.suggestion.level,
});

/** « Mon réseau » : Alex au centre, couronnes 1 à 4 dessinées, la couronne 5 et « À préciser » comptées. */
export async function myNetwork(db: Queryable, now = new Date()): Promise<NetworkView> {
  const { people, projects, lists, organizations, circleNames } = await collectSignals(db, now);
  const projectLabels = new Map([...projects.values()].map((p) => [p.id, p.label]));
  const labelOf = (key: string) => circleLabel(key, projectLabels, circleNames);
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
    // La place choisie à l'écran l'emporte sur la place calculée ; la couronne, elle, ne change pas.
    ...drawn.map((p) => {
      const at = p.place ?? position.get(p.row.item_id)!;
      return { ...nodeOf(p, at.x, at.y), moved: p.place !== null };
    }),
  ];
  const importance = await groupImportance(db);
  const membersOf = (list: { members: string[] }) => {
    const ids = new Set(list.members);
    return people
      .filter((p) => ids.has(p.row.item_id))
      .sort((a, b) => a.row.title.localeCompare(b.row.title, "fr"))
      .map((p) => ({ id: p.row.item_id, label: p.row.title, shown: drawnIds.has(p.row.item_id) }));
  };
  return {
    nodes,
    edges: await validatedEdges(db, drawnIds, projects),
    zones: sectors.map((s: Sector) => {
      const middle = (s.start + s.end) / 2;
      return {
        key: s.group,
        label: labelOf(s.group),
        count: s.count,
        path: sectorPath(s),
        labelX: Math.round((s.outer + 16) * Math.cos(middle)),
        labelY: Math.round((s.outer + 16) * Math.sin(middle)),
      };
    }),
    groups: allGroups.map((key) => ({ key, label: labelOf(key), importance: importance.get(key) ?? {} })),
    projects: [...projects.values()].map((p) => ({ id: p.id, label: p.label, color: p.color })),
    periphery: people
      .filter((p) => !drawnIds.has(p.row.item_id))
      .map((p) => ({
        id: p.row.item_id,
        label: p.row.title,
        level: p.level,
        group: groupOf(p),
        groups: p.groups,
        families: p.families,
        projects: p.projects,
        organizations: p.organizations,
        contactDays: p.contactDays,
      }))
      .sort((a, b) => (a.level ?? 6) - (b.level ?? 6) || a.label.localeCompare(b.label, "fr")),
    rings: ([1, 2, 3, 4, 5] as Level[]).map((level) => ({ level, radius: RING_RADIUS[level], label: LEVEL_LABEL[level] })),
    circles: lists
      .filter((l) => l.on_network)
      .map((l) => ({
        key: listGroupKey(l.id),
        listId: l.id,
        name: l.name,
        members: membersOf(l),
      })),
    // Une organisation dont toutes les fiches sont archivées n'a personne à montrer.
    organizations: organizations
      .map((o) => ({ id: o.id, name: o.name, onNetwork: o.on_network, members: membersOf(o) }))
      .filter((o) => o.members.length > 0 || o.onNetwork),
    otherLists: lists.filter((l) => !l.on_network).map((l) => ({ id: l.id, name: l.name, count: membersOf(l).length })),
    questions: people
      .flatMap((p) => {
        if (!p.question) return [];
        const { question, level } = p.question;
        const name = p.row.title;
        const project = p.projects[0] ? projectLabels.get(p.projects[0]) : undefined;
        const text =
          question === "proche"
            ? `Tu échanges souvent avec ${name}${project ? ` pour ${project}` : ", dans un cadre professionnel ou associatif"}. Est-ce aussi une personne proche ?`
            : `Garder ${name} dans « ${LEVEL_LABEL[level]} », même si vous n'échangez plus depuis trois mois ?`;
        return [{ personId: p.row.item_id, question, level, text }];
      })
      .sort((a, b) => a.text.localeCompare(b.text, "fr"))
      .slice(0, MAX_QUESTIONS),
  };
}

export type PersonNetwork = {
  center: NetworkNode;
  /** Les liens directs de la personne (premier degré), mentions comprises. */
  neighbours: NetworkNode[];
  edges: NetworkEdge[];
  /** Les groupes de ces personnes et leurs noms. */
  groups: NetworkView["groups"];
  /** Ce que la personne est pour Alex (rôles déclarés) et sa couronne dans « Mon réseau ». */
  forMe: { roles: string[]; level: Level | null; manual: boolean };
};

/**
 * La vue Relationnelle d'une fiche : la personne au centre, ses liens connus autour, Alex identifiable. La distance
 * se rapporte à la personne du centre (degrés), jamais à une intimité calculée entre deux tiers.
 */
export async function personNetwork(db: Queryable, personId: string, now = new Date()): Promise<PersonNetwork | null> {
  if (!z.uuid().safeParse(personId).success) return null;
  const { people, projects, circleNames } = await collectSignals(db, now);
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
  const center = nodeOf(me, 0, 0);
  const projectLabels = new Map([...projects.values()].map((p) => [p.id, p.label]));
  return {
    center,
    neighbours,
    edges,
    groups: [...new Set([center, ...neighbours].flatMap((n) => n.groups))]
      .sort((a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b))
      .map((key) => ({ key, label: circleLabel(key, projectLabels, circleNames), importance: {} })),
    forMe: { roles: roles.rows.map((r) => r.label), level: me.level, manual: me.manual },
  };
}

/** Les liens directs d'une personne, pour développer la vue d'une fiche sur demande (deuxième degré). */
export async function directLinks(db: Queryable, personId: string, now = new Date()) {
  const view = await personNetwork(db, personId, now);
  return view ? { neighbours: view.neighbours, edges: view.edges, groups: view.groups } : null;
}

// ── Choix d'Alex ─────────────────────────────────────────────────────────────────────────────

const coordinate = z.number().min(-MAP_LIMIT).max(MAP_LIMIT);
const placeInput = z.strictObject({ x: coordinate, y: coordinate });

export const proximityInput = z.strictObject({
  personId: z.uuid(),
  /** 1 à 5 : couronne choisie ; null : revenir à la suggestion. */
  level: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).nullable(),
  /** Garder aussi cette place à l'écran ; absent ou null : la place calculée sur la nouvelle couronne. */
  position: placeInput.nullable().optional(),
});

/** Placer une personne sur une couronne (ou la rendre à la suggestion). Ne modifie aucun lien ni étiquette. */
export async function setProximity(db: Queryable, input: z.input<typeof proximityInput>, actor: Actor) {
  const data = proximityInput.parse(input);
  return withTransaction(db, async (client) => {
    const exists = await client.query(`SELECT 1 FROM crm_people WHERE item_id = $1 AND merged_into IS NULL`, [data.personId]);
    if (!exists.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    const before = (
      await client.query<{ manual_level: Level | null } & PlaceRow>(
        `SELECT manual_level, map_x, map_y FROM crm_network_people WHERE person_id = $1 FOR UPDATE`,
        [data.personId],
      )
    ).rows[0];
    const place = data.position ? boundedPlace(data.position) : null;
    await client.query(
      `INSERT INTO crm_network_people (person_id, manual_level, manual_at, map_x, map_y)
       VALUES ($1, $2, CASE WHEN $2::smallint IS NULL THEN NULL ELSE now() END, $3, $4)
       ON CONFLICT (person_id) DO UPDATE SET manual_level = EXCLUDED.manual_level, manual_at = EXCLUDED.manual_at,
                                             map_x = EXCLUDED.map_x, map_y = EXCLUDED.map_y`,
      [data.personId, data.level, place?.x ?? null, place?.y ?? null],
    );
    await emitEvent(client, {
      type: "crm.network_changed",
      actor,
      payload: { what: data.level === null ? "proximity_reset" : "proximity_set" },
    });
    return { previous: before?.manual_level ?? null, previousPosition: placeOf(before), level: data.level };
  });
}

export const arrangeInput = z.strictObject({
  /** Une place à l'écran par personne ; null : rendre la bulle à sa place calculée. */
  places: z
    .array(z.strictObject({ personId: z.uuid(), position: placeInput.nullable() }))
    .min(1)
    .max(MAX_DRAWN)
    .refine((list) => new Set(list.map((p) => p.personId)).size === list.length, "Une seule place par personne."),
});

/**
 * Mode Organiser (16C) : déplacer des bulles, figer la disposition ou la remettre en place. Seule la place à l'écran change :
 * ni la proximité, ni un lien, ni une étiquette. Rend les places d'avant, pour « Annuler ».
 */
export async function arrangeNetwork(db: Queryable, input: z.input<typeof arrangeInput>, actor: Actor) {
  const { places } = arrangeInput.parse(input);
  return withTransaction(db, async (client) => {
    const ids = places.map((p) => p.personId);
    const known = await client.query(`SELECT 1 FROM crm_people WHERE item_id = ANY($1::uuid[]) AND merged_into IS NULL`, [ids]);
    if (known.rowCount !== ids.length) throw new AppError("NOT_FOUND", "Fiche introuvable. Recharge la carte.");
    const rows = await client.query<{ person_id: string } & PlaceRow>(
      `SELECT person_id, map_x, map_y FROM crm_network_people WHERE person_id = ANY($1::uuid[]) ORDER BY person_id FOR UPDATE`,
      [ids],
    );
    const before = new Map(rows.rows.map((r) => [r.person_id, placeOf(r)]));
    const next = places.map((p) => (p.position ? boundedPlace(p.position) : null));
    await client.query(
      `INSERT INTO crm_network_people (person_id, map_x, map_y)
       SELECT * FROM unnest($1::uuid[], $2::real[], $3::real[])
       ON CONFLICT (person_id) DO UPDATE SET map_x = EXCLUDED.map_x, map_y = EXCLUDED.map_y`,
      [ids, next.map((p) => p?.x ?? null), next.map((p) => p?.y ?? null)],
    );
    await emitEvent(client, {
      type: "crm.network_changed",
      actor,
      payload: { what: next.some((p) => p) ? "arranged" : "arrangement_reset" },
    });
    return { previous: ids.map((personId) => ({ personId, position: before.get(personId) ?? null })) };
  });
}

export const mainGroupInput = z.strictObject({
  personId: z.uuid(),
  /** La clé d'un de ses groupes ; null : le plus personnel. */
  group: z
    .string()
    .regex(/^[a-z0-9:-]{2,80}$/)
    .nullable(),
});

/**
 * Choisir le groupe principal d'une personne qui en a plusieurs (16E) : la zone où sa bulle se pose, rien d'autre. Un groupe
 * qu'elle quitte ensuite ne compte plus : l'ordre habituel reprend.
 */
export async function setMainGroup(db: Queryable, input: z.input<typeof mainGroupInput>, actor: Actor) {
  const { personId, group } = mainGroupInput.parse(input);
  return withTransaction(db, async (client) => {
    const exists = await client.query(`SELECT 1 FROM crm_people WHERE item_id = $1 AND merged_into IS NULL`, [personId]);
    if (!exists.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    if (group && isListGroup(group)) {
      const member = await client.query(
        `SELECT 1 FROM crm_list_members m JOIN crm_lists l ON l.id = m.list_id
          WHERE l.on_network AND m.person_id = $1 AND 'liste:' || l.id::text = $2`,
        [personId, group],
      );
      if (!member.rowCount) throw new AppError("INVALID_INPUT", "Cette personne n'est pas dans ce groupe. Recharge la carte.");
    }
    const before = await client.query<{ main_group: string | null }>(
      `SELECT main_group FROM crm_network_people WHERE person_id = $1 FOR UPDATE`,
      [personId],
    );
    await client.query(
      `INSERT INTO crm_network_people (person_id, main_group) VALUES ($1, $2)
       ON CONFLICT (person_id) DO UPDATE SET main_group = EXCLUDED.main_group`,
      [personId, group],
    );
    await emitEvent(client, { type: "crm.network_changed", actor, payload: { what: "main_group" } });
    return { previous: before.rows[0]?.main_group ?? null };
  });
}

export const networkOrganizationInput = z.strictObject({ organizationId: z.uuid(), onNetwork: z.boolean() });

/**
 * Montrer une organisation comme un groupe de « Mon réseau », ou l'en retirer (16F). Ni l'organisation, ni ses membres,
 * ni leur proximité ne changent ; retirée, elle garde ses réglages d'importance.
 */
export async function showOrganization(db: Queryable, input: z.input<typeof networkOrganizationInput>, actor: Actor) {
  const { organizationId, onNetwork } = networkOrganizationInput.parse(input);
  return withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE crm_organizations o SET on_network = $2 FROM items i WHERE o.item_id = $1 AND i.id = o.item_id AND i.archived_at IS NULL`,
      [organizationId, onNetwork],
    );
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "Organisation introuvable.");
    await emitEvent(client, { type: "crm.network_changed", actor, payload: { what: "organization_shown" } });
    return { ok: true };
  });
}

export const placementAnswerInput = z.strictObject({
  personId: z.uuid(),
  question: z.enum(PLACEMENT_QUESTIONS),
  /** « oui » fixe cette couronne ; « non » : rien ne change. Dans les deux cas, la question ne revient pas. */
  level: proximityInput.shape.level,
});

/** Répondre à une question sur une place : jamais un lien, une étiquette de relation ou une autorisation. */
export async function answerPlacementQuestion(db: Queryable, input: z.input<typeof placementAnswerInput>, actor: Actor) {
  const data = placementAnswerInput.parse(input);
  return withTransaction(db, async (client) => {
    const placed = data.level === null ? null : await setProximity(client, { personId: data.personId, level: data.level }, actor);
    const row = await client.query(
      `INSERT INTO crm_network_people (person_id, questions_closed)
       SELECT item_id, ARRAY[$2::text] FROM crm_people WHERE item_id = $1 AND merged_into IS NULL
       ON CONFLICT (person_id) DO UPDATE SET questions_closed =
         ARRAY(SELECT DISTINCT unnest(crm_network_people.questions_closed || EXCLUDED.questions_closed))`,
      [data.personId, data.question],
    );
    if (!row.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    await emitEvent(client, { type: "crm.network_changed", actor, payload: { what: "question_answered" } });
    return { previous: placed?.previous ?? null, previousPosition: placed?.previousPosition ?? null };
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
