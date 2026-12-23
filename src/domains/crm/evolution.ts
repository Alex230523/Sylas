import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import { activeOn, dayNumber, monthAt, monthNumber, referenceDay, type Day } from "./evolution-time";
import { knownLinks } from "./known-links";
import { circleLabel, circleOfType, groupRank, suggestProximity, type Level } from "./network-proximity";

/**
 * Communication V7, étape 09D (C11) : « Évolution », le réseau à une date passée. Uniquement des faits datés :
 *
 * - une date d'import, une étiquette, « importante » ou une couronne choisie aujourd'hui ne disent rien du passé ;
 * - une première rencontre attestée n'est pas une première trace disponible (mail, message, appel noté) ;
 * - un rôle ou un lien sans date de début va dans une couche à part, sans période inventée ;
 * - une fiche archivée ou fusionnée n'apparaît à aucune date.
 */

export type DatedRole = { label: string; circle: string | null; from: Day; to: Day | null };
export type EvolutionPerson = {
  id: string;
  label: string;
  /** Place stable : l'angle ne change jamais, seule la distance suit la proximité du moment. */
  angle: number;
  group: string;
  start: number;
  firstMet: { day: Day; approximate: boolean } | null;
  firstTrace: { day: Day; kind: string } | null;
  roles: DatedRole[];
  /** Couronne à partir de ce mois (index) ; null : connue, mais sans fait récent à cette date. */
  levels: { month: number; level: Level | null }[];
};
export type EvolutionEdge = { id: string; a: string; b: string; text: string; from: Day; to: Day | null };
export type EvolutionFact = { day: Day; month: number; approximate: boolean; text: string };
export type Evolution = {
  /** Premier mois, « AAAA-MM » ; le dernier est le mois en cours. */
  firstMonth: string;
  months: number;
  today: Day;
  people: EvolutionPerson[];
  sectors: { group: string; label: string; start: number; end: number }[];
  edges: EvolutionEdge[];
  facts: EvolutionFact[];
  undated: { id: string; text: string; detail: string; people: string[] }[];
  /** Personnes avec des faits datés, mais hors du dessin (il en montre 150) : elles restent dans la chronologie. */
  notDrawn: number;
};

export type EvolutionInput = {
  people: { id: string; label: string }[];
  roles: { person: string; label: string; circle: string | null; from: Day | null; to: Day | null }[];
  links: { id: string; a: string; b: string; aLabel: string; bLabel: string; text: string; from: Day | null; to: Day | null }[];
  affiliations: { id: string; person: string; organization: string; role: string | null; from: Day | null; to: Day | null }[];
  met: { person: string; day: Day; approximate: boolean }[];
  /** Un jour d'échange et son canal (« mail », « message », « appel noté »). */
  exchanges: { person: string; day: Day; kind: string }[];
  circleLabel?: (key: string) => string;
};

const MAX_DRAWN = 150;
const NO_CIRCLE = "sans";
const lowerBound = (sorted: readonly number[], value: number) => {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < value) low = middle + 1;
    else high = middle;
  }
  return low;
};
/** Nombre de valeurs dans ]after, until]. */
const between = (sorted: readonly number[], after: number, until: number) => lowerBound(sorted, until + 1) - lowerBound(sorted, after + 1);
const sortedUnique = (values: Iterable<number>) => [...new Set(values)].sort((a, b) => a - b);
function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(key(r));
    if (list) list.push(r);
    else map.set(key(r), [r]);
  }
  return map;
}

export function buildEvolution(input: EvolutionInput, today: Day): Evolution {
  const label = input.circleLabel ?? ((key: string) => circleLabel(key, new Map()));
  const names = new Map(input.people.map((p) => [p.id, p.label]));
  const past = (day: Day | null): day is Day => day !== null && day <= today;
  const rolesOf = groupBy(
    input.roles.filter((r) => names.has(r.person)),
    (r) => r.person,
  );
  const metOf = groupBy(
    input.met.filter((m) => names.has(m.person) && past(m.day)),
    (m) => m.person,
  );
  const exchangesOf = groupBy(
    input.exchanges.filter((e) => names.has(e.person) && past(e.day)),
    (e) => e.person,
  );

  const facts: Omit<EvolutionFact, "month">[] = [];
  const undated: Evolution["undated"] = [];
  const fact = (day: Day | null, text: string, approximate = false) => {
    if (past(day)) facts.push({ day, text, approximate });
  };
  const noStart = (to: Day | null) => (to ? `début inconnu, terminé le ${to}` : "période inconnue");

  type Draft = Omit<EvolutionPerson, "angle" | "start" | "levels"> & { days: number[]; months: number[]; metDays: number[]; first: Day };
  const drafts: Draft[] = [];
  for (const { id, label: name } of input.people) {
    const roles: DatedRole[] = [];
    for (const r of rolesOf.get(id) ?? []) {
      if (r.from === null)
        undated.push({
          id: `role-${id}-${r.label}`,
          text: `${name} : ${r.label.toLowerCase()} (pour toi)`,
          detail: noStart(r.to),
          people: [id],
        });
      else if (r.from <= today) {
        roles.push({ label: r.label, circle: r.circle, from: r.from, to: r.to });
        fact(r.from, `${name} devient pour toi : ${r.label.toLowerCase()}`);
        fact(r.to, `${name} n'est plus pour toi : ${r.label.toLowerCase()}`);
      }
    }
    const met = [...(metOf.get(id) ?? [])].sort((a, b) => a.day.localeCompare(b.day));
    const exchanges = [...(exchangesOf.get(id) ?? [])].sort((a, b) => a.day.localeCompare(b.day));
    const firstMet = met[0] ? { day: met[0].day, approximate: met[0].approximate } : null;
    const firstTrace = exchanges[0] ? { day: exchanges[0].day, kind: exchanges[0].kind } : null;
    if (firstMet) fact(firstMet.day, `Première rencontre attestée avec ${name}`, firstMet.approximate);
    if (firstTrace) fact(firstTrace.day, `Première trace disponible de ${name} : ${firstTrace.kind} (pas forcément la première rencontre)`);
    const starts = [firstMet?.day, firstTrace?.day, ...roles.map((r) => r.from)].filter((d): d is Day => Boolean(d)).sort();
    if (!starts.length) continue;
    // Le secteur vient du premier cercle daté ; il ne bouge plus ensuite.
    const group = [...roles].sort((a, b) => a.from.localeCompare(b.from)).find((r) => r.circle)?.circle ?? NO_CIRCLE;
    drafts.push({
      id,
      label: name,
      group,
      firstMet,
      firstTrace,
      roles,
      days: sortedUnique(exchanges.map((e) => dayNumber(e.day))),
      months: sortedUnique(exchanges.map((e) => monthNumber(e.day))),
      metDays: sortedUnique(met.map((m) => dayNumber(m.day))),
      first: starts[0]!,
    });
  }

  const edges: EvolutionEdge[] = [];
  for (const l of input.links) {
    if (l.from === null) undated.push({ id: l.id, text: l.text, detail: noStart(l.to), people: [l.a, l.b] });
    else if (l.from <= today) {
      edges.push({ id: l.id, a: l.a, b: l.b, text: l.text, from: l.from, to: l.to });
      fact(l.from, `Début : ${l.text}`);
      fact(l.to, `Fin : ${l.text}`);
    }
  }
  for (const a of input.affiliations) {
    const name = names.get(a.person);
    if (!name) continue;
    const what = `${name} · ${a.organization}${a.role ? ` (${a.role})` : ""}`;
    if (a.from === null) undated.push({ id: a.id, text: what, detail: noStart(a.to), people: [a.person] });
    else fact(a.from, `Arrivée : ${what}`);
    if (a.from !== null) fact(a.to, `Départ : ${what}`);
  }

  facts.sort((a, b) => a.day.localeCompare(b.day) || a.text.localeCompare(b.text, "fr"));
  const first = monthNumber(facts[0]?.day ?? today);
  const months = monthNumber(today) - first + 1;
  const firstMonth = monthAt("0000-01", first);

  // 150 personnes au plus dans le dessin : celles qui ont le plus de faits datés ; toutes restent dans la chronologie.
  const weight = (d: Draft) => d.roles.length * 1000 + d.metDays.length * 50 + d.days.length;
  const drawn = [...drafts].sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id)).slice(0, MAX_DRAWN);
  const byGroup = groupBy(drawn, (d) => d.group);
  const order = [...byGroup.keys()].sort((a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b));
  const total = order.reduce((n, g) => n + Math.max(2, byGroup.get(g)!.length), 0);
  const sectors: Evolution["sectors"] = [];
  const people: EvolutionPerson[] = [];
  let cursor = -Math.PI / 2;
  for (const group of order) {
    const members = byGroup.get(group)!.sort((a, b) => a.first.localeCompare(b.first) || a.id.localeCompare(b.id));
    const span = (Math.PI * 2 * Math.max(2, members.length)) / total;
    sectors.push({ group, label: group === NO_CIRCLE ? "Sans cercle daté" : label(group), start: cursor, end: cursor + span });
    members.forEach((d, i) => {
      const start = monthNumber(d.first) - first;
      const levels: EvolutionPerson["levels"] = [];
      let previous: Level | null = null;
      for (let m = start; m < months; m++) {
        const day = referenceDay(monthAt(firstMonth, m), today);
        const reference = dayNumber(day);
        const roles = d.roles.filter((r) => activeOn(r, day));
        const level: Level | null = suggestProximity(
          {
            groups: [...new Set(roles.map((r) => r.circle).filter((c): c is string => c !== null))],
            declared: [],
            // Ni « importante », ni étiquette, ni couronne choisie : ce sont des réglages d'aujourd'hui.
            important: false,
            exchangeDays90: between(d.days, reference - 90, reference),
            activeMonths12: between(d.months, first + m - 12, first + m),
            mailsSent: false,
            mailsReceived: false,
            messageDays90: 0,
            mailDays90: 0,
            callDays90: 0,
            metDays12: between(d.metDays, reference - 365, reference),
            projects: 0,
            firstTrace: null,
            lastExchange: null,
          },
          previous,
        ).level;
        if (!levels.length || levels.at(-1)!.level !== level) levels.push({ month: m, level });
        previous = level;
      }
      people.push({
        id: d.id,
        label: d.label,
        angle: Math.round((cursor + ((i + 0.5) / members.length) * span) * 1000) / 1000,
        group,
        start,
        firstMet: d.firstMet,
        firstTrace: d.firstTrace,
        roles: d.roles,
        levels,
      });
    });
    cursor += span;
  }
  const shown = new Set(people.map((p) => p.id));
  return {
    firstMonth,
    months,
    today,
    people,
    sectors,
    edges: edges.filter((e) => shown.has(e.a) && shown.has(e.b)),
    facts: facts.map((f) => ({ ...f, month: monthNumber(f.day) - first })),
    undated: undated.sort((a, b) => a.text.localeCompare(b.text, "fr")),
    notDrawn: drafts.length - drawn.length,
  };
}

const EXCHANGE_LABEL: Record<string, string> = { mail_received: "mail", mail_sent: "mail", message: "message", call: "appel noté" };

/** Les faits datés du carnet, lus dans leurs tables ; `created_at` et `observed_at` (l'import) ne sont jamais lus. */
export async function networkEvolution(db: Queryable, now = new Date()): Promise<Evolution> {
  const today = localDate(now);
  const projects = new Map((await listContexts(db)).filter(isProjectContext).map((c) => [c.id, c]));
  const [people, roles, links, affiliations, met, exchanges] = await Promise.all([
    db.query<{ id: string; label: string }>(
      `SELECT p.item_id AS id, i.title AS label FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state <> 'pending_delete' ORDER BY i.title, i.id`,
    ),
    db.query<{ person: string; type_id: string; family: string; label: string; from: string | null; to: string | null }>(
      `SELECT r.person_item_id AS person, r.type_id, t.family, t.label, r.started_on::text AS from, r.ended_on::text AS to
         FROM crm_person_roles r JOIN crm_relation_types t ON t.id = r.type_id WHERE r.validation = 'validated' ORDER BY r.id`,
    ),
    knownLinks(db, projects),
    db.query<{ id: string; person: string; organization: string; role: string | null; from: string | null; to: string | null }>(
      `SELECT a.id, a.person_item_id AS person, i.title AS organization, a.role, a.started_on::text AS from, a.ended_on::text AS to
         FROM crm_affiliations a JOIN items i ON i.id = a.organization_item_id
        WHERE a.validation = 'validated' AND a.status <> 'unconfirmed' AND i.archived_at IS NULL ORDER BY a.id`,
    ),
    db.query<{ person: string; day: string; approximate: boolean }>(
      `SELECT person, day::text, bool_and(approximate) AS approximate FROM (
         SELECT ep.person_id AS person, (e.occurred_at AT TIME ZONE 'Europe/Brussels')::date AS day, e.approximate
           FROM crm_encounters e JOIN crm_encounter_people ep ON ep.encounter_id = e.id WHERE e.occurred_at <= $1
         UNION ALL
         SELECT cp.person_item_id, (cp.occurrence_start AT TIME ZONE 'Europe/Brussels')::date, false
           FROM calendar_participants cp WHERE cp.met = 'met' AND cp.person_item_id IS NOT NULL AND cp.occurrence_start <= $1
       ) facts GROUP BY person, day`,
      [now],
    ),
    // Les invitations et les notes ne sont pas des échanges.
    db.query<{ person: string; day: string; kind: string }>(
      `SELECT person_item_id AS person, (occurred_at AT TIME ZONE 'Europe/Brussels')::date::text AS day, min(kind) AS kind
         FROM crm_interactions WHERE kind IN ('mail_received', 'mail_sent', 'call', 'message') AND occurred_at <= $1
        GROUP BY 1, 2`,
      [now],
    ),
  ]);
  const labels = new Map([...projects].map(([id, c]) => [id, c.label]));
  return buildEvolution(
    {
      people: people.rows,
      roles: roles.rows.map((r) => ({
        person: r.person,
        label: r.label,
        circle: circleOfType(r.type_id, r.family),
        from: r.from,
        to: r.to,
      })),
      links: links.map((l) => ({
        id: l.id,
        a: l.a,
        b: l.b,
        aLabel: l.aLabel,
        bLabel: l.bLabel,
        text: l.text,
        from: l.startedOn,
        to: l.endedOn,
      })),
      affiliations: affiliations.rows,
      met: met.rows,
      exchanges: exchanges.rows.map((e) => ({ ...e, kind: EXCHANGE_LABEL[e.kind] ?? e.kind })),
      circleLabel: (key) => circleLabel(key, labels),
    },
    today,
  );
}
