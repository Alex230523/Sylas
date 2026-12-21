import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/organizations/:id/projets — relie l'organisation à un projet existant (partenaire, sponsor…) :
 * c'est ce qui en fait une organisation suivie (`crm.organization.project.link`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const organizationId = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.organization.project.link", (body) => ({ ...(body as object), organizationId })), {
      status: 201,
    });
  } catch (error) {
    return failure(error);
  }
}
