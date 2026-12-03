import { z } from "zod";
import { AppError } from "@/lib/errors";
import { saveFrameText } from "@/domains/halloffame/recap";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/hall-of-fame/recap/:annee { frameText } — le texte du cadre de l'année réécrit par Alex (vide : celui de SYLAS). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ annee: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { annee } = await params;
    const year = Number(annee);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new AppError("NOT_FOUND", "année inconnue");
    const { frameText } = await readJson(request, z.object({ frameText: z.string().max(400).nullable() }));
    await saveFrameText(getPool(), year, frameText, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
