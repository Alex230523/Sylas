import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/hall-of-fame/recap { year } — recalcule les chiffres d'une année
 * (l'année en cours : jusqu'à aujourd'hui). Le texte du cadre écrit par Alex
 * est gardé ; sinon SYLAS compose le sien (Claude ne l'écrit que le 31 décembre).
 * Action `hof.recap.recompute`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "hof.recap.recompute"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
