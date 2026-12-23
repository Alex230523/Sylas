import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { HISTORY_LABEL, listFieldChanges, type HistoryField } from "./completion";

/**
 * L'historique des changements d'une personne (Communication V7, étape 10C, C12) : postes, fonctions associatives,
 * employeurs, diplômes, coordonnées, déménagements. Chaque changement dit la date du FAIT (si elle est connue), celle
 * où SYLAS l'a appris, sa source, l'avant et l'après. Une adresse n'est jamais montrée ni gardée.
 */
export const CHANGE_KINDS = {
  poste: { label: "Postes", fields: ["job_title"] },
  association: { label: "Fonctions associatives", fields: ["association"] },
  employeur: { label: "Employeurs", fields: ["organization"] },
  diplome: { label: "Diplômes", fields: ["diploma"] },
  coordonnees: { label: "Coordonnées", fields: ["emails", "phones", "addresses", "move"] },
} as const satisfies Record<string, { label: string; fields: HistoryField[] }>;
export type ChangeKind = keyof typeof CHANGE_KINDS;
const KIND_OF = new Map<string, ChangeKind>(
  (Object.keys(CHANGE_KINDS) as ChangeKind[]).flatMap((k) => CHANGE_KINDS[k].fields.map((f) => [f, k] as const)),
);

export type PersonChange = {
  key: string;
  /** Identifiant du journal : absent pour un changement lu dans les affiliations ou les rôles, corrigés sur place. */
  id: string | null;
  kind: ChangeKind;
  label: string;
  oldValue: string | null;
  newValue: string | null;
  factOn: string | null;
  learnedAt: string;
  source: string;
  sourceHref: string | null;
  /** Ce que la correction peut faire ici. */
  undo: "restore" | "remove" | null;
};

const SOURCE = {
  mail: "Signature d'un mail",
  affiliation: "Organisations de la fiche",
  queue: "Ta réponse dans « À compléter »",
  manual: "Modifié dans SYLAS",
  icloud: "Reçu d'iCloud",
} as const;

export async function personChanges(db: Queryable, personId: string, kind: ChangeKind | null = null): Promise<PersonChange[]> {
  if (!z.uuid().safeParse(personId).success) return [];
  const [journal, affiliations, roles] = await Promise.all([
    listFieldChanges(db, personId, 200),
    db.query<{
      id: string;
      organization: string;
      role: string | null;
      started_on: string | null;
      ended_on: string | null;
      observed_at: Date;
    }>(
      `SELECT a.id, i.title AS organization, a.role, a.started_on::text, a.ended_on::text, a.observed_at
         FROM crm_affiliations a JOIN items i ON i.id = a.organization_item_id
        WHERE a.person_item_id = $1 AND a.validation = 'validated' AND (a.started_on IS NOT NULL OR a.ended_on IS NOT NULL)`,
      [personId],
    ),
    db.query<{ id: string; label: string; context: string; started_on: string | null; ended_on: string | null; created_at: Date }>(
      `SELECT r.id, t.label, c.label AS context, r.started_on::text, r.ended_on::text, r.created_at
         FROM crm_person_roles r JOIN crm_relation_types t ON t.id = r.type_id JOIN contexts c ON c.id = r.context_id
        WHERE r.person_item_id = $1 AND r.validation = 'validated' AND (r.started_on IS NOT NULL OR r.ended_on IS NOT NULL)`,
      [personId],
    ),
  ]);
  const out: PersonChange[] = [];
  for (const c of journal) {
    const k = KIND_OF.get(c.field);
    if (!k || c.undoneAt) continue;
    out.push({
      key: `journal/${c.id}`,
      id: c.id,
      kind: k,
      label: c.field === "addresses" ? "Adresse postale modifiée" : HISTORY_LABEL[c.field],
      oldValue: c.oldValue,
      newValue: c.newValue,
      factOn: c.factOn,
      learnedAt: c.at,
      source: c.origin === "noted" ? "Noté par toi" : SOURCE[c.source],
      sourceHref: c.source === "mail" && c.sourceItemId ? `/mails/${c.sourceItemId}` : null,
      undo: c.origin === "noted" ? "remove" : c.field === "addresses" ? null : "restore",
    });
  }
  // Affiliations et rôles datés : lus à leur place, jamais recopiés. Un changement déjà au journal n'est pas redit.
  const told = new Set(journal.filter((c) => c.field === "organization" && !c.undoneAt).map((c) => c.newValue?.toLowerCase()));
  const dated = (
    prefix: string,
    k: ChangeKind,
    row: { id: string; started_on: string | null; ended_on: string | null },
    what: string,
    learned: Date,
    label: string,
  ) => {
    const base = {
      id: null,
      kind: k,
      label,
      learnedAt: learned.toISOString(),
      source: "Fiche : période déclarée",
      sourceHref: null,
      undo: null,
    };
    if (row.started_on) out.push({ ...base, key: `${prefix}/${row.id}/debut`, oldValue: null, newValue: what, factOn: row.started_on });
    if (row.ended_on) out.push({ ...base, key: `${prefix}/${row.id}/fin`, oldValue: what, newValue: null, factOn: row.ended_on });
  };
  for (const a of affiliations.rows)
    if (a.ended_on || !told.has(a.organization.toLowerCase()))
      dated("affiliation", "employeur", a, [a.role, a.organization].filter(Boolean).join(" · "), a.observed_at, HISTORY_LABEL.organization);
  for (const r of roles.rows) dated("role", "association", r, `${r.label} · ${r.context}`, r.created_at, HISTORY_LABEL.association);
  const when = (c: PersonChange) => c.factOn ?? localDate(new Date(c.learnedAt));
  return out.filter((c) => !kind || c.kind === kind).sort((a, b) => when(b).localeCompare(when(a)) || a.key.localeCompare(b.key));
}

const value = z
  .string()
  .trim()
  .max(200)
  .nullish()
  .transform((v) => v || null);
const pastDay = z.iso.date();
export const noteChangeInput = z
  .strictObject({
    personId: z.uuid(),
    field: z.enum(["job_title", "organization", "association", "diploma", "move"]),
    oldValue: value,
    newValue: value,
    factOn: pastDay.nullish(),
  })
  .refine((d) => d.field === "move" || d.oldValue || d.newValue, "indique au moins l'avant ou l'après")
  .refine((d) => d.field !== "move" || d.factOn, "un déménagement se note avec sa date");
export const dateChangeInput = z.strictObject({ id: z.uuid(), factOn: pastDay.nullable() });

const notFuture = (day: string | null | undefined, today: string) => {
  if (day && day > today) throw new AppError("INVALID_INPUT", "Un changement noté a déjà eu lieu : choisis une date passée.");
};

/** Noter un fait que la fiche ne porte pas (diplôme, ancien poste…). Un déménagement : sa date, jamais une adresse. */
export async function noteChange(db: Queryable, input: z.input<typeof noteChangeInput>, actor: Actor, today = localDate()) {
  const data = noteChangeInput.parse(input);
  notFuture(data.factOn, today);
  return withTransaction(db, async (client) => {
    const known = await client.query(
      `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL WHERE p.item_id = $1`,
      [data.personId],
    );
    if (!known.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    const move = data.field === "move";
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO crm_field_changes (person_id, field, old_value, new_value, source, origin, fact_on)
         VALUES ($1, $2, $3, $4, 'manual', 'noted', $5) RETURNING id`,
        [data.personId, data.field, move ? null : data.oldValue, move ? null : data.newValue, data.factOn ?? null],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "crm.change_noted", actor, payload: { action: "added" } });
    return { id };
  });
}

/** Corriger la date du fait ; celle où SYLAS l'a appris ne change pas. */
export async function dateChange(db: Queryable, input: z.input<typeof dateChangeInput>, actor: Actor, today = localDate()) {
  const data = dateChangeInput.parse(input);
  notFuture(data.factOn, today);
  return withTransaction(db, async (client) => {
    const done = await client.query(`UPDATE crm_field_changes SET fact_on = $2 WHERE id = $1 AND undone_at IS NULL`, [
      data.id,
      data.factOn,
    ]);
    if (!done.rowCount) throw new AppError("NOT_FOUND", "Ce changement est introuvable.");
    await emitEvent(client, { type: "crm.change_noted", actor, payload: { action: "dated" } });
    return { id: data.id };
  });
}
