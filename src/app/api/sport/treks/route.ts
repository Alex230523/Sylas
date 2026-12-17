import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/sport/treks — regroupe des jours de randonnée en un trek (`sport.trek.group`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.trek.group"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
