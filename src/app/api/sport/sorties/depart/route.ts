import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/sorties/depart { kind } — crée un modèle de départ (footing, fractionné, tempo, sortie longue). Action `sport.run_template.preset`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.run_template.preset"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
