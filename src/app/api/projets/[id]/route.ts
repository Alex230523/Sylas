import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/projets/<casquette> { status?, favorite? } — statut ou étoile d'un projet. Action `business.project.settings`. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    // La casquette vient de l'adresse, jamais du corps.
    return json(
      await ownerAction(request, "business.project.settings", (body) => ({ ...(body as object), contextId: decodeURIComponent(id) })),
    );
  } catch (error) {
    return failure(error);
  }
}
