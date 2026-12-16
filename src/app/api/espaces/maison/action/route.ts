import { z } from "zod";
import { runHomeService } from "@/connectors/home-accounts";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";
import { requireMemberApi } from "@/server/session";

/**
 * POST /api/espaces/maison/action { entityId, service, data? } — le geste d'un
 * proche sur un appareil de la maison (lot 16). Espace « Maison » en écriture ;
 * le cœur ne lui permet que lumières, prises, ventilateurs, chauffage, volets
 * et lecteurs (`memberRefusal`), jamais une serrure, l'alarme, une porte ni une
 * scène. 30 gestes par minute et par proche.
 *
 * Comme le geste d'Alex, il appelle Home Assistant avant d'écrire : il n'est
 * pas encore une action de la couche d'actions (lot 17, service extérieur
 * hors transaction). La porte vérifie l'espace, relu en base.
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
    const session = await requireMemberApi(request, "maison", "write");
    if (!allowRequest(`maison-proche:${session.userId}`, 30, 60_000)) throw new AppError("RATE_LIMITED");
    const input = await readJson(request, schema);
    return json(await runHomeService(getPool(), getKeyring(), input, `member:${session.userId}`, "member"));
  } catch (error) {
    return failure(error);
  }
}
