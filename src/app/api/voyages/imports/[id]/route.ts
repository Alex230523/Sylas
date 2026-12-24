import { undoImportPreview, undoReportText } from "@/domains/travel/pin-traveler-import";
import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/voyages/imports/:id — l'essai d'annulation : ce qui partirait, ce
 * qui serait gardé, sans rien toucher. DELETE — annule le lot (`travel.import.undo`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const report = await undoImportPreview(getPool(), uuidParam((await params).id));
    return json({ ...report, message: undoReportText(report) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const report = await ownerAction(request, "travel.import.undo", () => ({ id }));
    return json({ ...report, message: undoReportText(report) });
  } catch (error) {
    return failure(error);
  }
}
