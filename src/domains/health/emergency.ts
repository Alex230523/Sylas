import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { patchOf } from "../../lib/patch";
import {
  EMERGENCY_RELATION_KEYS,
  EMERGENCY_RELATIONS,
  MAX_EMERGENCY_CONTACTS,
  phoneNotice,
  resolvePhone,
  samePhone,
  suggestFromFreeText,
  type EmergencyRelation,
  type EmergencySuggestion,
  type PhoneEntry,
  type PhoneResolution,
  type SuggestionPerson,
} from "./emergency-format";
import { HEALTH_CONTEXT, open, seal } from "./secure";

/**
 * Contacts d'urgence (plan unique 36) : plusieurs fiches du CRM, dans l'ordre
 * où les appeler, chacune avec un numéro préféré et un lien facultatif.
 *
 * La relation est une donnée de santé : l'identifiant de la fiche, son nom et
 * son numéro au moment du choix, le lien, tout est dans un JSON chiffré propre
 * à la ligne. Le CRM n'en sait rien — ni lien entre éléments, ni événement qui
 * nomme la fiche, ni ligne lisible en base. Une fusion ou une suppression
 * faite dans Contacts se lit donc ici, au moment d'afficher : une fiche fondue
 * mène à celle qui l'a reçue ; une fiche retirée garde le nom et le numéro notés.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

const phoneText = z.string().trim().max(60);

const storedSchema = z.object({
  personId: z.uuid(),
  /** Nom de la fiche au dernier enregistrement : ce qui reste si elle quitte les contacts. */
  name: z.string(),
  /** Numéro choisi ; null = « le premier de sa fiche ». */
  phone: phoneText.nullable(),
  /** Numéro à appeler au dernier enregistrement (choisi ou premier) : gardé si la fiche n'en a plus. */
  savedPhone: phoneText.nullable(),
  relation: z.enum(EMERGENCY_RELATION_KEYS).nullable(),
});
type Stored = z.infer<typeof storedSchema>;

export const emergencyContactSchema = z.object({
  personId: z.uuid(),
  phone: phoneText.nullish().transform((v) => v || null),
  relation: z
    .enum(EMERGENCY_RELATION_KEYS)
    .nullish()
    .transform((v) => v ?? null),
});
export const emergencyContactPatchSchema = patchOf(emergencyContactSchema);
export const emergencyOrderSchema = z.object({ ids: z.array(z.uuid()).min(1).max(MAX_EMERGENCY_CONTACTS) });

export type EmergencyContact = {
  id: string;
  /** Rang d'appel, à partir de 1. */
  position: number;
  /** La fiche à ouvrir (celle qui a reçu une fusion, le cas échéant) ; null si elle a quitté les contacts. */
  personId: string | null;
  name: string;
  relation: EmergencyRelation | null;
  relationLabel: string | null;
  /** Numéros actuels de la fiche (vide si elle a quitté les contacts). */
  phones: PhoneEntry[];
  chosenPhone: string | null;
  savedPhone: string | null;
  phone: string | null;
  phoneLabel: string | null;
  phoneSource: PhoneResolution["source"];
  /** active : la fiche choisie ; merged : fondue dans une autre, qui la remplace ; removed : n'est plus dans les contacts. */
  state: "active" | "merged" | "removed";
  /** Même personne qu'un contact placé plus haut (après une fusion faite dans Contacts). */
  duplicateOf: number | null;
  notices: string[];
};

type Row = { id: string; position: number; data: Stored };
type PersonRow = { item_id: string; title: string; phones: PhoneEntry[]; merged_into: string | null; archived_at: Date | null };

async function readRows(db: Queryable, keyring: Keyring): Promise<Row[]> {
  const rows = (
    await db.query<{ id: string; position: number; data_enc: string }>(
      `SELECT id, position, data_enc FROM health_emergency_contacts ORDER BY position`,
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    position: r.position,
    data: storedSchema.parse(JSON.parse(open(keyring, r.data_enc, HEALTH_CONTEXT.emergencyContact(r.id))!)),
  }));
}

async function peopleById(db: Queryable, ids: readonly string[]): Promise<Map<string, PersonRow>> {
  if (!ids.length) return new Map();
  const rows = (
    await db.query<PersonRow>(
      `SELECT p.item_id, i.title, p.phones, p.merged_into, i.archived_at
         FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE p.item_id = ANY($1::uuid[])`,
      [ids],
    )
  ).rows;
  return new Map(rows.map((r) => [r.item_id, r]));
}

/**
 * Suit les fusions faites dans Contacts : une fiche fondue mène à celle qui
 * l'a reçue, jusqu'à une fiche vivante. Rend null si la chaîne finit sur une
 * fiche retirée (ou introuvable).
 */
async function resolvePeople(db: Queryable, ids: readonly string[]): Promise<Map<string, PersonRow | null>> {
  const known = await peopleById(db, ids);
  for (let hop = 0; hop < 5; hop++) {
    const next = [...known.values()].map((p) => p.merged_into).filter((id): id is string => id !== null && !known.has(id));
    if (!next.length) break;
    for (const [id, row] of await peopleById(db, next)) known.set(id, row);
  }
  const resolved = new Map<string, PersonRow | null>();
  for (const id of ids) {
    let current = known.get(id) ?? null;
    for (let hop = 0; current?.merged_into && hop < 5; hop++) current = known.get(current.merged_into) ?? null;
    resolved.set(id, current && !current.archived_at && !current.merged_into ? current : null);
  }
  return resolved;
}

function present(row: Row, person: PersonRow | null, seen: Map<string, number>): EmergencyContact {
  const { data } = row;
  const phones = person ? person.phones : [];
  const resolution = resolvePhone(data.phone, phones, data.savedPhone);
  const state: EmergencyContact["state"] = !person ? "removed" : person.item_id === data.personId ? "active" : "merged";
  const notices: string[] = [];
  if (state === "removed") notices.push("Cette personne n'est plus dans tes contacts : nom et numéro notés quand tu l'as choisie.");
  if (state === "merged") notices.push(`Fiche fusionnée dans Contacts avec « ${person!.title} » : c'est elle qui compte maintenant.`);
  const duplicateOf = person ? (seen.get(person.item_id) ?? null) : null;
  if (duplicateOf) notices.push(`Même personne que le contact n° ${duplicateOf} : tu peux retirer celui-ci.`);
  const phoneLine = phoneNotice(resolution.source, data.phone);
  if (phoneLine) notices.push(phoneLine);
  return {
    id: row.id,
    position: row.position,
    personId: person?.item_id ?? null,
    name: person?.title ?? data.name,
    relation: data.relation,
    relationLabel: data.relation ? EMERGENCY_RELATIONS[data.relation] : null,
    phones,
    chosenPhone: data.phone,
    savedPhone: data.savedPhone,
    phone: resolution.phone,
    phoneLabel: resolution.label,
    phoneSource: resolution.source,
    state,
    duplicateOf,
    notices,
  };
}

/** Les contacts d'urgence, dans l'ordre d'appel (lecture avec le trousseau : zone santé seulement). */
export async function listEmergencyContacts(db: Queryable, keyring: Keyring): Promise<EmergencyContact[]> {
  const rows = await readRows(db, keyring);
  const resolved = await resolvePeople(
    db,
    rows.map((r) => r.data.personId),
  );
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const person = resolved.get(row.data.personId) ?? null;
    const contact = present(row, person, seen);
    if (person && !seen.has(person.item_id)) seen.set(person.item_id, row.position);
    return contact;
  });
}

/** Une fiche que l'on peut choisir : dans les contacts, ni retirée ni fondue dans une autre. */
async function choosablePerson(db: Queryable, personId: string): Promise<PersonRow> {
  const person = (await peopleById(db, [personId])).get(personId);
  if (!person || person.archived_at || person.merged_into) {
    throw new AppError("INVALID_INPUT", "cette personne n'est pas (ou plus) dans tes contacts");
  }
  return person;
}

function checkPhone(person: PersonRow, phone: string | null): string | null {
  if (!phone) return null;
  const found = person.phones.find((p) => p.value === phone || samePhone(p.value, phone));
  if (!found) throw new AppError("INVALID_INPUT", "ce numéro n'est pas sur sa fiche : ajoute-le dans Contacts, puis choisis-le ici");
  return found.value;
}

function snapshot(person: PersonRow, phone: string | null, relation: EmergencyRelation | null): Stored {
  return {
    personId: person.item_id,
    name: person.title,
    phone,
    savedPhone: resolvePhone(phone, person.phones).phone,
    relation,
  };
}

/** Un seul rédacteur à la fois : les rangs et le « pas deux fois la même personne » se vérifient sous ce verrou. */
async function lockList(db: Queryable): Promise<void> {
  await db.query(`LOCK TABLE health_emergency_contacts IN SHARE ROW EXCLUSIVE MODE`);
}

async function writeRow(db: Queryable, keyring: Keyring, id: string, position: number, data: Stored, insert: boolean): Promise<void> {
  const sealed = seal(keyring, JSON.stringify(data), HEALTH_CONTEXT.emergencyContact(id));
  if (insert) {
    await db.query(`INSERT INTO health_emergency_contacts (id, position, data_enc) VALUES ($1, $2, $3)`, [id, position, sealed]);
  } else {
    await db.query(`UPDATE health_emergency_contacts SET data_enc = $2, updated_at = now() WHERE id = $1`, [id, sealed]);
  }
}

async function changed(db: Queryable, actor: Actor, action: "created" | "updated" | "deleted"): Promise<void> {
  await emitEvent(db, { type: "health.record_changed", actor, payload: { part: "emergency_contacts", action } });
}

export async function addEmergencyContact(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof emergencyContactSchema>,
  actor: Actor,
): Promise<string> {
  const data = emergencyContactSchema.parse(input);
  return withTransaction(db, async (client) => {
    await lockList(client);
    const rows = await readRows(client, keyring);
    if (rows.length >= MAX_EMERGENCY_CONTACTS) throw new AppError("INVALID_INPUT", `${MAX_EMERGENCY_CONTACTS} contacts d'urgence au plus`);
    const person = await choosablePerson(client, data.personId);
    const resolved = await resolvePeople(
      client,
      rows.map((r) => r.data.personId),
    );
    if ([...resolved.values()].some((p) => p?.item_id === person.item_id)) {
      throw new AppError("CONFLICT", "cette personne est déjà dans tes contacts d'urgence");
    }
    const id = crypto.randomUUID();
    await writeRow(client, keyring, id, rows.length + 1, snapshot(person, checkPhone(person, data.phone), data.relation), true);
    await changed(client, actor, "created");
    return id;
  });
}

/**
 * Modifie un contact : le numéro préféré, le lien, ou la fiche elle-même
 * (pour rattacher un contact dont la fiche a quitté les contacts). Le nom et
 * le numéro gardés se mettent à jour à chaque enregistrement.
 */
export async function updateEmergencyContact(
  db: Queryable,
  keyring: Keyring,
  id: string,
  input: z.input<typeof emergencyContactPatchSchema>,
  actor: Actor,
): Promise<void> {
  const patch = emergencyContactPatchSchema.parse(input);
  await withTransaction(db, async (client) => {
    await lockList(client);
    const rows = await readRows(client, keyring);
    const row = rows.find((r) => r.id === id);
    if (!row) throw new AppError("NOT_FOUND");
    const resolved = await resolvePeople(
      client,
      rows.map((r) => r.data.personId),
    );
    const relation = patch.relation === undefined ? row.data.relation : (patch.relation ?? null);
    const phone = patch.phone === undefined ? row.data.phone : patch.phone || null;
    let next: Stored;
    if (patch.personId !== undefined) {
      const person = await choosablePerson(client, patch.personId);
      if (rows.some((r) => r.id !== id && resolved.get(r.data.personId)?.item_id === person.item_id)) {
        throw new AppError("CONFLICT", "cette personne est déjà dans tes contacts d'urgence");
      }
      // Une autre fiche : l'ancien numéro choisi ne la concerne pas, sauf s'il y figure aussi.
      const keep = patch.phone !== undefined ? phone : person.phones.some((p) => phone && samePhone(p.value, phone)) ? phone : null;
      next = snapshot(person, checkPhone(person, keep), relation);
    } else {
      const person = resolved.get(row.data.personId) ?? null;
      if (person) {
        // Après une fusion, la fiche qui compte est celle qui a reçu l'autre : la référence la suit.
        // Un numéro déjà noté et disparu de la fiche ne bloque pas un autre changement (le lien, par exemple).
        next = snapshot(person, patch.phone === undefined ? phone : checkPhone(person, phone), relation);
      } else {
        if (phone && phone !== row.data.phone && phone !== row.data.savedPhone) {
          throw new AppError("INVALID_INPUT", "cette personne n'est plus dans tes contacts : choisis d'abord une fiche");
        }
        next = { ...row.data, relation, phone };
      }
    }
    await writeRow(client, keyring, id, row.position, next, false);
    await changed(client, actor, "updated");
  });
}

/** Nouvel ordre d'appel : la liste complète des identifiants, du premier au dernier. */
export async function reorderEmergencyContacts(db: Queryable, input: z.input<typeof emergencyOrderSchema>, actor: Actor): Promise<void> {
  const { ids } = emergencyOrderSchema.parse(input);
  await withTransaction(db, async (client) => {
    await lockList(client);
    const current = (await client.query<{ id: string }>(`SELECT id FROM health_emergency_contacts`)).rows.map((r) => r.id);
    if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((id) => current.includes(id))) {
      throw new AppError("CONFLICT", "la liste a changé entre-temps : recharge la page");
    }
    for (const [index, id] of ids.entries()) {
      await client.query(`UPDATE health_emergency_contacts SET position = $2 WHERE id = $1`, [id, index + 1]);
    }
    await changed(client, actor, "updated");
  });
}

export async function deleteEmergencyContact(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    await lockList(client);
    const removed = await client.query<{ position: number }>(`DELETE FROM health_emergency_contacts WHERE id = $1 RETURNING position`, [
      id,
    ]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND");
    await client.query(`UPDATE health_emergency_contacts SET position = position - 1 WHERE position > $1`, [removed.rows[0]!.position]);
    await changed(client, actor, "deleted");
    // L'identifiant de la ligne seulement : ni la fiche, ni le nom.
    await audit(client, { actor, action: "health.record_deleted", target: id, details: { kind: "emergency_contact" }, ...meta });
  });
}

/** Les fiches que l'on peut choisir, avec leurs numéros, pour la zone santé (choix et propositions). */
export async function choosablePeople(db: Queryable): Promise<SuggestionPerson[]> {
  const rows = (
    await db.query<{ item_id: string; title: string; phones: PhoneEntry[] }>(
      `SELECT p.item_id, i.title, p.phones
         FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.merged_into IS NULL
        ORDER BY lower(i.title)`,
    )
  ).rows;
  return rows.map((r) => ({ id: r.item_id, name: r.title, phones: r.phones }));
}

/** Propositions tirées du texte libre de la fiche : à associer d'un geste, jamais toutes seules. */
export function emergencySuggestions(
  freeText: string | null,
  people: readonly SuggestionPerson[],
  contacts: readonly EmergencyContact[],
): EmergencySuggestion[] {
  const linked = new Set(contacts.map((c) => c.personId).filter((id): id is string => id !== null));
  return suggestFromFreeText(freeText, people, linked);
}
