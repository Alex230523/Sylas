import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { updatePerson } from "./people";
import { listTouches } from "./touch";
import { RESET_ON, type ResetOn, type Touch } from "./touch-rules";

/**
 * Relations à entretenir (Communication V7, étape 10C) : les gestes d'Alex. Rien ne contacte la personne, rien ne
 * part vers iCloud. Seul « Activer » pose un rythme ; reporter, suspendre et désactiver n'effacent aucun échange.
 */
const day = z.iso.date();
const days = z.number().int().min(7).max(730);
const resetOn = z.enum(Object.keys(RESET_ON) as [ResetOn, ...ResetOn[]]);
const reason = z
  .string()
  .trim()
  .max(200)
  .nullish()
  .transform((v) => v || null);

export const touchInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("activate"), personId: z.uuid(), days, resetOn: resetOn.default("any"), reason }),
  z.strictObject({ action: z.literal("snooze"), personId: z.uuid(), until: day }),
  z.strictObject({ action: z.literal("pause"), personId: z.uuid() }),
  z.strictObject({ action: z.literal("resume"), personId: z.uuid() }),
  z.strictObject({ action: z.literal("disable"), personId: z.uuid() }),
  /** « Pas pour cette personne » : la proposition ne revient plus. */
  z.strictObject({ action: z.literal("dismiss"), personId: z.uuid() }),
]);

async function patch(db: Queryable, personId: string, values: Record<string, unknown>) {
  const keys = Object.keys(values);
  await db.query(
    `INSERT INTO crm_person_reminders (person_id, ${keys.join(", ")}) VALUES ($1, ${keys.map((_, i) => `$${i + 2}`).join(", ")})
     ON CONFLICT (person_id) DO UPDATE SET ${keys.map((k) => `${k} = EXCLUDED.${k}`).join(", ")}`,
    [personId, ...Object.values(values)],
  );
}

export async function changeTouch(
  db: Queryable,
  input: z.input<typeof touchInput>,
  actor: Actor,
  today = localDate(),
): Promise<Touch | null> {
  const data = touchInput.parse(input);
  return withTransaction(db, async (client) => {
    const person = (
      await client.query<{ days: number | null }>(
        `SELECT p.keep_in_touch_days AS days FROM crm_people p JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL
          WHERE p.item_id = $1 FOR UPDATE OF p`,
        [data.personId],
      )
    ).rows[0];
    if (!person) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    if (["snooze", "pause", "resume"].includes(data.action) && person.days === null)
      throw new AppError("CONFLICT", "Aucun rappel n'est actif pour cette personne.");
    switch (data.action) {
      case "activate":
        await updatePerson(client, data.personId, { keepInTouchDays: data.days }, actor);
        await patch(client, data.personId, {
          reset_on: data.resetOn,
          reason: data.reason,
          // Changer le rythme d'une personne déjà suivie ne déplace pas son point de départ.
          ...(person.days === null ? { activated_on: today } : {}),
          snoozed_until: null,
          paused_on: null,
          dismissed_at: null,
        });
        break;
      case "snooze":
        if (data.until <= today) throw new AppError("INVALID_INPUT", "Choisis une date à venir.");
        await patch(client, data.personId, { snoozed_until: data.until });
        break;
      case "pause":
        await patch(client, data.personId, { paused_on: today });
        break;
      case "resume":
        await patch(client, data.personId, { paused_on: null });
        break;
      case "disable":
        await updatePerson(client, data.personId, { keepInTouchDays: null }, actor);
        await patch(client, data.personId, { snoozed_until: null, paused_on: null, activated_on: null });
        break;
      case "dismiss":
        await patch(client, data.personId, { dismissed_at: new Date() });
        break;
    }
    // Le geste seulement : jamais qui, ni le motif.
    await emitEvent(client, { type: "crm.touch_changed", actor, payload: { action: data.action } });
    return (await listTouches(client, { personId: data.personId, today }))[0] ?? null;
  });
}
