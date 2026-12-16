import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/medical/lab-reports — nouvelle prise de sang et ses valeurs (connexion récente). Action `health.lab_report.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.lab_report.create", (body) => body, { maxBytes: 256 * 1024 }), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
