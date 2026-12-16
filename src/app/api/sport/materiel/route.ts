import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/materiel — ajoute un matériel. Action `sport.equipment.save`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.equipment.save", (equipment) => ({ id: null, equipment })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
