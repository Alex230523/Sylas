import { z } from "zod";
import { localDate } from "@/lib/time";
import { saveYearRecap, yearStats } from "@/domains/halloffame/recap";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/hall-of-fame/recap { year } — recalcule les chiffres d'une année
 * (l'année en cours : jusqu'à aujourd'hui). Le texte du cadre écrit par Alex
 * est gardé ; sinon SYLAS compose le sien (Claude ne l'écrit que le 31 décembre).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { year } = await readJson(request, z.object({ year: z.number().int().min(2000).max(2100) }));
    const pool = getPool();
    const stats = await yearStats(pool, year, localDate());
    return json({ recap: await saveYearRecap(pool, year, stats, null, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
