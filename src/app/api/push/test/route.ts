import { audit } from "@/lib/audit/audit";
import { AppError } from "@/lib/errors";
import { sendPushToAll } from "@/lib/notifications/push";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool, getPushSender } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/push/test — envoie une notification de test à tous les appareils abonnés. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const send = getPushSender();
    if (!send) throw new AppError("CONFLICT", "notifications push non configurées (clés VAPID absentes)");
    const pool = getPool();
    const result = await sendPushToAll(
      pool,
      { title: "SYLAS", body: "Notification de test : tout fonctionne.", href: "/reglages/notifications" },
      send,
    );
    await audit(pool, { actor: "owner", action: "notifications.push_tested", details: result, ...requestMeta(request) });
    return json(result);
  } catch (error) {
    return failure(error);
  }
}
