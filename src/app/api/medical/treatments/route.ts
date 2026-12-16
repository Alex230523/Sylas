import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/treatments — nouveau complément ou médicament (zone santé : connexion récente). Action `health.treatment.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.treatment.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
