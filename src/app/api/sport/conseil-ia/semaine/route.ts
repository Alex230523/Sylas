import { z } from "zod";
import { applyAdvicePlan } from "@/domains/sport/ai-advice";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/sport/conseil-ia/semaine { keys } — inscrit dans l'agenda les séances proposées qu'Alex a cochées
 * (tout ou rien). Seules des clés arrivent : la séance, le jour et la durée viennent du conseil gardé. Aucun
 * appel à l'IA ici.
 */
export const dynamic = "force-dynamic";

const input = z.strictObject({
  keys: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}:(salle|course)$/))
    .min(1)
    .max(7),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const body = await readJson(request, input);
    return json({ ok: true, ...(await applyAdvicePlan(getPool(), getKeyring(), body, "owner")) });
  } catch (error) {
    return failure(error);
  }
}
