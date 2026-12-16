import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/organizations — crée une organisation (ou retrouve celle de ce nom). Action `crm.organization.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ organization: await ownerAction(request, "crm.organization.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
