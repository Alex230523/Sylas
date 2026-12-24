import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { docFromText } from "./compose-doc";
import { saveComposition } from "./compositions";
import { parseUnsubscribe } from "./unsubscribe";

export const unsubscribeInput = z.strictObject({ mailId: z.uuid(), method: z.enum(["link", "mail"]) });

/**
 * Commence un désabonnement (V7 M6, étape 11A). « link » : Alex a ouvert la page lui-même dans son navigateur, SYLAS
 * note seulement la date. « mail » : un mail est préparé dans la fenêtre de rédaction, qu'Alex relit et envoie. SYLAS
 * n'ouvre jamais le lien de son côté.
 */
export async function startUnsubscribe(
  db: Queryable,
  input: z.input<typeof unsubscribeInput>,
  actor: Actor,
): Promise<{ compositionId: string | null }> {
  const data = unsubscribeInput.parse(input);
  return withTransaction(db, async (client) => {
    const mail = (
      await client.query<{ sender: string | null; header: string | null; connector_id: string; folder: string }>(
        `SELECT lower(from_address) AS sender, list_unsubscribe AS header, connector_id, folder FROM mail_messages WHERE item_id = $1`,
        [data.mailId],
      )
    ).rows[0];
    if (!mail?.sender) throw new AppError("NOT_FOUND", "Mail introuvable.");
    if (mail.folder === "spam")
      throw new AppError("INVALID_INPUT", "Un indésirable ne propose pas de désabonnement : y répondre confirmerait ton adresse.");
    const options = parseUnsubscribe(mail.header, mail.sender);
    if (!options[data.method]) throw new AppError("INVALID_INPUT", "Ce mail ne propose pas ce désabonnement.");
    let compositionId: string | null = null;
    if (data.method === "mail") {
      const { to, subject, body } = options.mail!;
      const draft = await saveComposition(
        client,
        {
          connectorId: mail.connector_id,
          to: [{ name: null, address: to }],
          subject,
          document: docFromText(body || subject, () => randomUUID()),
        },
        actor,
      );
      compositionId = draft.id;
    }
    await client.query(
      `INSERT INTO mail_unsubscribes (sender, method) VALUES ($1, $2)
       ON CONFLICT (sender) DO UPDATE SET method = EXCLUDED.method, requested_at = now()`,
      [mail.sender, data.method],
    );
    await emitEvent(client, { type: "mail.unsubscribe_started", actor, payload: { method: data.method } });
    await audit(client, { actor, action: "mail.unsubscribe_started", target: data.mailId, details: { method: data.method } });
    return { compositionId };
  });
}
