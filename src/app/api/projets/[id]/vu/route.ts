import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/projets/<casquette>/vu — la fenêtre du projet vient d'être ouverte. Action `business.project.seen`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    // La casquette vient de l'adresse ; le corps est vide.
    return json(await ownerAction(request, "business.project.seen", () => ({ contextId: decodeURIComponent(id) })));
  } catch (error) {
    return failure(error);
  }
}
