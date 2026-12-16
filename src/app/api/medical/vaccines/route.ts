import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/vaccines — nouveau vaccin (connexion récente). Action `health.vaccine.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.vaccine.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
