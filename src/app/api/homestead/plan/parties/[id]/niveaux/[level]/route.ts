import { levelPatchSchema, removeLevel, updateLevel } from "@/domains/homestead/plan";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/homestead/plan/parties/:id/niveaux/:level — nom, hauteur ; DELETE — enlève le niveau (le plus haut ou le plus bas, vide). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; level: string }> };

function levelOf(value: string): number {
  const level = Number(value);
  if (!Number.isInteger(level) || level < -3 || level > 6) throw new AppError("NOT_FOUND", "niveau introuvable");
  return level;
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id, level } = await params;
    const input = await readJson(request, levelPatchSchema);
    await updateLevel(getPool(), uuidParam(id), levelOf(level), input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id, level } = await params;
    await removeLevel(getPool(), uuidParam(id), levelOf(level), "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
