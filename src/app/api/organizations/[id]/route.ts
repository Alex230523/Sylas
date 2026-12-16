import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/organizations/:id — site, domaine des mails, notes, contexte. Action `crm.organization.update`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ organization: await ownerAction(request, "crm.organization.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}
