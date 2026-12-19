import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { isModuleEnabled } from "../../lib/modules/settings";
import { notify } from "../../lib/notifications/notifications";
import { shareSchema, shareMessage } from "./shared";

export const bridgeInput = z.strictObject({
  items: z
    .array(shareSchema.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) }))
    .min(1)
    .max(20),
});
export async function receiveMessages(db: Queryable, keys: Keyring, input: z.infer<typeof bridgeInput>, actor: Actor) {
  // Module coupé : la relève du Mac est refusée, et le dit (elle garde son curseur et réessaiera).
  if (!(await isModuleEnabled(db, "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé dans SYLAS.");
  return withTransaction(db, async (client) => {
    let added = 0;
    for (const { digest, ...message } of input.items) {
      const result = await client.query("INSERT INTO message_receipts(digest) VALUES($1) ON CONFLICT DO NOTHING RETURNING digest", [
        digest,
      ]);
      if (!result.rows.length) continue;
      if ((await shareMessage(client, keys, message, actor, digest)).created) added++;
    }
    if (added)
      await notify(client, {
        level: "info",
        title: "Messages",
        // Pas de compte : l'alerte reste la même tant qu'elle n'est pas lue, un nombre y serait vite faux.
        body: "De nouveaux messages sont arrivés.",
        source: "messages",
        href: "/messages",
        // Une seule alerte non lue à la fois : une relève toutes les deux minutes ne doit pas empiler les notifications.
        dedupeKey: "messages:nouveaux",
        push: true,
      });
    return { added };
  });
}
