import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST — largeur d'une colonne pour un écran et un format (`width: null` : largeur de départ). */
export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "appearance.panes.save"));
  } catch (error) {
    return failure(error);
  }
}
