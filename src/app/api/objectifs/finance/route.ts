import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/objectifs/finance — ajoute un objectif de finance. Action `objectives.finance.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "objectives.finance.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
