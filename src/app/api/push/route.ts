import { z } from "zod";
import { audit } from "@/lib/audit/audit";
import { deletePushSubscription, pushSubscriptionSchema, savePushSubscription } from "@/lib/notifications/push";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST   /api/push { subscription, deviceLabel? } — abonne cet appareil aux notifications push
 * DELETE /api/push { endpoint }                    — le désabonne
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const body = await readJson(
      request,
      z.object({ subscription: pushSubscriptionSchema, deviceLabel: z.string().trim().max(80).nullish() }),
    );
    const meta = requestMeta(request);
    const pool = getPool();
    await savePushSubscription(pool, body.subscription, { deviceLabel: body.deviceLabel, userAgent: meta.userAgent });
    await audit(pool, { actor: "owner", action: "notifications.push_subscribed", details: { device: body.deviceLabel ?? null }, ...meta });
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { endpoint } = await readJson(request, z.object({ endpoint: z.url() }));
    const pool = getPool();
    const removed = await deletePushSubscription(pool, endpoint);
    if (removed) await audit(pool, { actor: "owner", action: "notifications.push_unsubscribed", ...requestMeta(request) });
    return json({ removed });
  } catch (error) {
    return failure(error);
  }
}
