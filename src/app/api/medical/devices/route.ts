import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/devices — noter un appareil de santé (connexion récente). Action `health.device.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.device.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
