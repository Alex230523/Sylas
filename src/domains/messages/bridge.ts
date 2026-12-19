import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { notify } from "../../lib/notifications/notifications";
import { shareSchema, shareMessage } from "./shared";

export const bridgeInput = z.strictObject({
  items: z
    .array(shareSchema.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) }))
    .min(1)
    .max(20),
});
export async function receiveMessages(db: Queryable, keys: Keyring, input: z.infer<typeof bridgeInput>, actor: Actor) {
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
        body: added === 1 ? "Un nouveau message reçu." : added + " nouveaux messages reçus.",
        source: "messages",
        href: "/messages",
        push: true,
      });
    return { added };
  });
}
