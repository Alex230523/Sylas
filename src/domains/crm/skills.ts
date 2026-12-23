import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { searchDirectory, type DirectoryEntry } from "./directory";
import { matchName } from "./format";
import { SOURCES } from "./identities";
import { skillGroupLabel, skillKey, skillMatches } from "./skill-terms";

/**
 * Communication V7, étape 09D (C11) : les compétences du carnet. Renseignées ou confirmées par Alex, avec leur terme
 * d'origine et leur contexte ; aucune note, aucun classement, et une disponibilité toujours inconnue tant que la
 * personne ne l'a pas dite.
 */

export type Skill = {
  id: string;
  label: string;
  domain: string | null;
  context: string | null;
  confirmedOn: string | null;
  suggested: boolean;
};

type Row = {
  id: string;
  person_item_id: string;
  label: string;
  domain: string | null;
  context: string | null;
  confirmed_on: string | null;
  validation: string;
};
const COLUMNS = "s.id, s.person_item_id, s.label, s.domain, s.context, s.confirmed_on::text, s.validation";
const toSkill = (r: Row): Skill => ({
  id: r.id,
  label: r.label,
  domain: r.domain,
  context: r.context,
  confirmedOn: r.confirmed_on,
  suggested: r.validation === "suggested",
});

/** Les compétences d'une fiche, celles à valider en dernier. */
export async function listSkills(db: Queryable, personId: string): Promise<Skill[]> {
  const rows = await db.query<Row>(
    `SELECT ${COLUMNS} FROM crm_skills s WHERE s.person_item_id = $1 AND s.validation <> 'rejected' ORDER BY s.validation DESC, lower(s.label)`,
    [personId],
  );
  return rows.rows.map(toSkill);
}

const optional = (max: number, min = 1) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => v === "" || v.length >= min, "Texte trop court.")
    .nullish()
    .transform((v) => v || null);

export const skillInput = z.strictObject({
  personId: z.uuid(),
  label: z.string().trim().min(2).max(80),
  domain: optional(60, 2),
  context: optional(200),
  /** Confirmée aujourd'hui : la personne l'a dit, ou Alex l'a vu. */
  confirmed: z.boolean().default(false),
  source: z.enum(SOURCES).default("manual"),
  /** « suggested » : lue quelque part, elle attend Alex et n'apparaît dans aucune recherche. */
  validation: z.enum(["validated", "suggested"]).default("validated"),
});

export async function addSkill(db: Queryable, input: z.input<typeof skillInput>, actor: Actor, now = new Date()) {
  const data = skillInput.parse(input);
  // Seul Alex confirme, et seul lui fait revenir une compétence écartée.
  const mine = actor === "owner";
  const validated = data.validation === "validated";
  return withTransaction(db, async (client) => {
    const person = await client.query(
      `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND p.merged_into IS NULL AND i.archived_at IS NULL`,
      [data.personId],
    );
    if (!person.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    const row = await client.query<{ id: string }>(
      `INSERT INTO crm_skills (person_item_id, label, domain, context, source, validation, confirmed_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (person_item_id, lower(btrim(label))) DO UPDATE
         SET domain = excluded.domain, context = excluded.context, validation = 'validated', confirmed_on = excluded.confirmed_on, source = excluded.source
         WHERE crm_skills.validation = 'rejected' AND $8
       RETURNING id`,
      [
        data.personId,
        data.label,
        data.domain,
        data.context,
        data.source,
        data.validation,
        mine && validated && data.confirmed ? localDate(now) : null,
        mine && validated,
      ],
    );
    if (!row.rows[0]) throw new AppError("CONFLICT", "Cette compétence est déjà sur la fiche.");
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "skill", action: "created" } });
    return { id: row.rows[0].id };
  });
}

export const skillDecisionInput = z.strictObject({
  id: z.uuid(),
  /** Confirmer (aussi une suggestion), revenir à « renseignée », accepter sans confirmer ou écarter une suggestion. */
  decision: z.enum(["confirm", "unconfirm", "accept", "reject"]),
});

export async function decideSkill(db: Queryable, input: z.input<typeof skillDecisionInput>, actor: Actor, now = new Date()) {
  const data = skillDecisionInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = await client.query(
      `UPDATE crm_skills SET validation = CASE WHEN $2 = 'reject' THEN 'rejected' ELSE 'validated' END,
              confirmed_on = CASE WHEN $2 = 'confirm' THEN $3::date END
        WHERE id = $1 AND validation = ANY (CASE WHEN $2 = 'confirm' THEN ARRAY['validated', 'suggested']
                                                 WHEN $2 = 'unconfirm' THEN ARRAY['validated'] ELSE ARRAY['suggested'] END)
        RETURNING id`,
      [data.id, data.decision, localDate(now)],
    );
    if (!row.rowCount) throw new AppError("CONFLICT", "Compétence introuvable ou déjà traitée.");
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "skill", action: "updated" } });
    return { decided: data.decision };
  });
}

export async function removeSkill(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const row = await client.query("DELETE FROM crm_skills WHERE id = $1 RETURNING id", [id]);
    if (!row.rowCount) throw new AppError("NOT_FOUND", "Compétence introuvable.");
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "skill", action: "removed" } });
    return { removed: true };
  });
}

// ── Explorer ─────────────────────────────────────────────────────────────────────────────────

const text = z.string().trim().max(100).default("").catch("");
export const skillFilter = z.object({
  q: text,
  domain: text,
  language: text,
  city: text,
  project: text,
  organization: text,
});
export type SkillFilter = z.infer<typeof skillFilter>;

export type SkillHit = {
  id: string;
  name: string;
  /** Les compétences qui répondent (toutes, si aucune n'est cherchée), avec le terme d'origine. */
  skills: Skill[];
  /** Un indice, pas une compétence : sa fonction contient le mot cherché. */
  jobHint: string | null;
  jobTitle: string | null;
  organizations: string[];
  projects: string[];
  city: string | null;
  languages: string[];
  lastExchange: string | null;
  lastMet: string | null;
};

export type SkillView = {
  hits: SkillHit[];
  /** Regroupement des variantes : un nom, les termes d'origine, le nombre de personnes. Ordre alphabétique, jamais un classement. */
  groups: { key: string; label: string; terms: string[]; people: number }[];
  options: { domains: string[]; languages: string[]; cities: string[]; projects: { id: string; label: string }[]; organizations: string[] };
  /** Fiches qui ont au moins une compétence : une absence de résultat n'est pas une absence de compétence. */
  filled: number;
};

const uniqueNames = (values: readonly (string | null | undefined)[]) => {
  const seen = new Map<string, string>();
  for (const v of values) if (v?.trim() && !seen.has(matchName(v))) seen.set(matchName(v), v.trim());
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "fr"));
};

export async function exploreSkills(db: Queryable, input: Partial<SkillFilter> = {}): Promise<SkillView> {
  const f = skillFilter.parse(input);
  const [directory, skills, details, affiliations] = await Promise.all([
    searchDirectory(db, { limit: 5000, sort: "name" }),
    db.query<Row>(`SELECT ${COLUMNS} FROM crm_skills s WHERE s.validation = 'validated' ORDER BY lower(s.label)`),
    db.query<{ item_id: string; languages: string[] }>(`SELECT item_id, languages FROM crm_people WHERE cardinality(languages) > 0`),
    db.query<{ person: string; title: string }>(
      `SELECT a.person_item_id AS person, i.title FROM crm_affiliations a JOIN items i ON i.id = a.organization_item_id
        WHERE a.validation = 'validated' AND a.status = 'current' AND i.archived_at IS NULL`,
    ),
  ]);
  const people = new Map(directory.people.map((p) => [p.id, p]));
  const languagesOf = new Map(details.rows.map((r) => [r.item_id, r.languages]));
  const organizationsOf = new Map<string, string[]>();
  for (const a of affiliations.rows) organizationsOf.set(a.person, [...(organizationsOf.get(a.person) ?? []), a.title]);
  const skillsOf = new Map<string, Skill[]>();
  const groups = new Map<string, { label: string; terms: Set<string>; people: Set<string> }>();
  const domains: (string | null)[] = [];
  for (const r of skills.rows) {
    // Une fiche archivée ou fusionnée ne compte nulle part.
    if (!people.has(r.person_item_id)) continue;
    skillsOf.set(r.person_item_id, [...(skillsOf.get(r.person_item_id) ?? []), toSkill(r)]);
    const key = skillKey(r.label);
    const group = groups.get(key) ?? { label: skillGroupLabel(r.label), terms: new Set<string>(), people: new Set<string>() };
    group.terms.add(r.label);
    group.people.add(r.person_item_id);
    groups.set(key, group);
    domains.push(r.domain);
  }
  const orgs = (p: DirectoryEntry) => uniqueNames([p.organization, ...(organizationsOf.get(p.id) ?? [])]);
  const same = (a: string | null, b: string) => a !== null && matchName(a) === matchName(b);
  const searching = Object.values(f).some(Boolean);
  const hits: SkillHit[] = [];
  for (const p of directory.people) {
    const mine = skillsOf.get(p.id) ?? [];
    const matched = mine.filter((s) => (!f.q || skillMatches(f.q, s.label)) && (!f.domain || same(s.domain, f.domain)));
    const jobHint = f.q && !f.domain && !matched.length && p.jobTitle && skillMatches(f.q, p.jobTitle) ? p.jobTitle : null;
    if (!searching ? !mine.length : (f.q || f.domain) && !matched.length && !jobHint) continue;
    const languages = languagesOf.get(p.id) ?? [];
    const organizations = orgs(p);
    if (f.language && !languages.some((l) => same(l, f.language))) continue;
    if (f.city && !same(p.city, f.city)) continue;
    if (f.project && !p.projects.some((x) => x.id === f.project)) continue;
    if (f.organization && !organizations.some((o) => same(o, f.organization))) continue;
    hits.push({
      id: p.id,
      name: p.displayName,
      skills: matched,
      jobHint,
      jobTitle: p.jobTitle,
      organizations,
      projects: p.projects.map((x) => x.label),
      city: p.city,
      languages,
      lastExchange: p.lastExchangeAt ? localDate(p.lastExchangeAt) : null,
      lastMet: p.lastMetAt ? localDate(p.lastMetAt) : null,
    });
  }
  // Une compétence connue d'abord, puis les simples indices ; dans chaque partie, l'ordre alphabétique.
  hits.sort((a, b) => Number(!a.skills.length) - Number(!b.skills.length) || a.name.localeCompare(b.name, "fr"));
  const projects = new Map(directory.people.flatMap((p) => p.projects.map((x) => [x.id, x.label] as const)));
  return {
    hits,
    groups: [...groups]
      .map(([key, g]) => ({ key, label: g.label, terms: [...g.terms], people: g.people.size }))
      .sort((a, b) => a.label.localeCompare(b.label, "fr")),
    options: {
      domains: uniqueNames(domains),
      languages: uniqueNames([...languagesOf].filter(([id]) => people.has(id)).flatMap(([, l]) => l)),
      cities: uniqueNames(directory.people.map((p) => p.city)),
      projects: [...projects].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, "fr")),
      organizations: uniqueNames(directory.people.flatMap(orgs)),
    },
    filled: skillsOf.size,
  };
}
