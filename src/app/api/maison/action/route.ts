import { z } from "zod";
import { runHomeService } from "@/connectors/home-accounts";
import { allowRequest } from "@/server/rate-limit";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/maison/action { entityId, service, data? } — un geste sur un
 * appareil (allumer, tamiser, poser une scène…). Le cœur vérifie l'appareil,
 * le geste et ses paramètres ; une serrure, l'alarme ou une porte motorisée
 * sont toujours refusées. 60 gestes par minute.
 */
export const dynamic = "force-dynamic";

const schema = z.object({
  entityId: z.string().max(255),
  service: z
    .string()
    .regex(/^[a-z_]+$/)
    .max(40),
  data: z.record(z.string(), z.union([z.number(), z.string().max(40)])).optional(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    if (!allowRequest("maison-action", 60, 60_000)) throw new AppError("RATE_LIMITED");
    const input = await readJson(request, schema);
    return json(await runHomeService(getPool(), getKeyring(), input, "owner", "alex"));
  } catch (error) {
    return failure(error);
  }
}
