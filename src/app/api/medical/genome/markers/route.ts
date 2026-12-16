import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/genome/markers — suivre un marqueur (rsid, libellé, note) (connexion récente). Action `health.genome_marker.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.genome_marker.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
