import { z } from "zod";
import { moveHabit } from "@/domains/journal/habits";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/journal/habitudes/:id/deplacer { direction: "up" | "down" } — change l'ordre des habitudes. */
export const dynamic = "force-dynamic";

const schema = z.object({ direction: z.enum(["up", "down"]) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { direction } = await readJson(request, schema);
    await moveHabit(getPool(), id, direction, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
