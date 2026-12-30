import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { linkItems } from "../../lib/items/links";
import { createPerson } from "../crm/people";
import { INSIGHT_CONTEXT, type DocumentPerson } from "./reading";
import { openText, sealText } from "./secure";

/**
 * Les personnes citées par un document lu (29/12/2026) : Claude les relève, Alex décide. « Ajouter aux
 * contacts » crée la fiche (ou retrouve celle qui porte déjà cette adresse) et la relie au document ;
 * rien n'est créé d'office. La liste, avec ses coordonnées, reste chiffrée avec la lecture.
 */
export const documentPersonInput = z.strictObject({
  documentId: z.uuid(),
  /** La place de la personne dans la liste lue. */
  index: z.number().int().min(0).max(20),
  /** Créer aussi la fiche dans les contacts iCloud (si un carnet modifiable existe). */
  inICloud: z.boolean(),
});

/** Prénom et nom depuis un nom complet : le premier mot, puis le reste (« Camille de la Fiction »). */
export function splitPersonName(name: string): { givenName: string; familyName: string } {
  const words = name.replace(/\s+/g, " ").trim().split(" ");
  return { givenName: words[0] ?? "", familyName: words.slice(1).join(" ") };
}

export async function addDocumentPerson(db: Queryable, keyring: Keyring, input: z.infer<typeof documentPersonInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ people_enc: string | null }>(
        `SELECT x.people_enc FROM document_insights x JOIN items i ON i.id = x.document_item_id
          WHERE x.document_item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF x`,
        [input.documentId],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "Ce document n'a pas été lu.");
    const context = INSIGHT_CONTEXT.people(input.documentId);
    const people = row.people_enc ? (JSON.parse(openText(keyring, row.people_enc, context) ?? "[]") as DocumentPerson[]) : [];
    const person = people[input.index];
    if (!person) throw new AppError("NOT_FOUND", "Personne introuvable dans ce document. Actualise la page.");
    if (person.personId) throw new AppError("CONFLICT", "Cette personne est déjà reliée à une fiche.");
    if (!person.name) throw new AppError("INVALID_INPUT", "Le document ne donne pas de nom : crée la fiche à la main.");

    // La même adresse désigne la même personne : on relie, on ne crée pas de doublon.
    const known = person.email
      ? (await client.query<{ id: string }>("SELECT person_item_id AS id FROM crm_emails WHERE email = $1 LIMIT 1", [person.email])).rows[0]
      : undefined;
    const personId =
      known?.id ??
      (
        await createPerson(
          client,
          {
            ...splitPersonName(person.name),
            organization: person.organization || undefined,
            jobTitle: person.role || undefined,
            emails: person.email ? [{ label: null, value: person.email }] : [],
            phones: person.phone ? [{ label: null, value: person.phone }] : [],
            inICloud: input.inICloud,
          },
          actor,
        )
      ).id;
    await linkItems(client, { fromItemId: input.documentId, toItemId: personId, relation: "involves" }, actor);
    people[input.index] = { ...person, personId };
    await client.query("UPDATE document_insights SET people_enc = $2 WHERE document_item_id = $1", [
      input.documentId,
      sealText(keyring, JSON.stringify(people), context),
    ]);
    // Dit ce qui s'est passé, jamais qui : ni nom, ni adresse.
    await emitEvent(client, { type: "document.person_added", actor, itemId: input.documentId, payload: { created: !known } });
    return { personId, created: !known };
  });
}
