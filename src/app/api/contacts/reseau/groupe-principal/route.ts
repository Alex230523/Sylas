import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/reseau/groupe-principal { personId, group | null } — action `crm.network.main_group`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.network.main_group"));
  } catch (error) {
    return failure(error);
  }
}
