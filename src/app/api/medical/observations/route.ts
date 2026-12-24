import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/observations — saisir une mesure à la main (connexion récente). Action `health.observation.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "health.observation.add");
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
