import { memberAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * POST /api/espaces/vacances/:id/checklist { title } — un proche ajoute une
 * chose à préparer à un voyage partagé (`travel.shared_checklist.add`).
 * Espace « Vacances » en écriture (lot 16).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const tripId = uuidParam((await params).id);
    const created = await memberAction(request, "travel.shared_checklist.add", (body) => ({
      tripId,
      title: (body as { title?: unknown } | null)?.title,
    }));
    return json(created, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
