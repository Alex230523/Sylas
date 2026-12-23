import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/competences { personId, label, domain?, context?, confirmed? } — action `crm.skill.add`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.skill.add"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
