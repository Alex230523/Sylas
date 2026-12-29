import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/objectifs/bilans — note (ou refait) le bilan d'un mois. Action `objectives.review.save`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    return json(await ownerAction(request, "objectives.review.save"));
  } catch (error) {
    return failure(error);
  }
}
