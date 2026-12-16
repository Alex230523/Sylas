import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/practitioners { personId, specialty? } — une personne du CRM devient soignant (connexion récente). Action `health.practitioner.save`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "health.practitioner.save");
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
