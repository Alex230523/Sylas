import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/conseils/decision { keys, decision } — accepter ou refuser des propositions du conseiller. Action `sport.advice.decide`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.advice.decide"));
  } catch (error) {
    return failure(error);
  }
}
