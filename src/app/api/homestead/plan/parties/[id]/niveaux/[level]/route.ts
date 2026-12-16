import { AppError } from "@/lib/errors";
import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/homestead/plan/parties/:id/niveaux/:level (`homestead.level.update`) ; DELETE — retire le niveau (`homestead.level.remove`). */
export const dynamic = "force-dynamic";

function levelOf(value: string): number {
  const level = Number(value);
  if (!Number.isInteger(level) || level < -3 || level > 6) throw new AppError("NOT_FOUND", "niveau introuvable");
  return level;
}

type Context = { params: Promise<{ id: string; level: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const p = await params;
    const id = uuidParam(p.id);
    const level = p.level;
    const n = levelOf(level);
    await ownerAction(request, "homestead.level.update", (patch) => ({ id, level: n, patch }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const p = await params;
    const id = uuidParam(p.id);
    const level = p.level;
    const n = levelOf(level);
    await ownerAction(request, "homestead.level.remove", () => ({ id, level: n }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
