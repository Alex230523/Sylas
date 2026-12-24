import { proposeFiling } from "@/domains/messages/media-filing";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/messages/medias/:id/rangement — ce que « Ranger » propose : titre, projet, double éventuel ;
 * POST { title, category, contextId, acceptDuplicate } — ranger au coffre (`messages.media.file`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const pool = getPool();
    const proposal = await proposeFiling(pool, getKeyring(), uuidParam((await params).id));
    const projects = (await listContexts(pool)).filter(isProjectContext).map((c) => ({ id: c.id, label: c.label }));
    return json({ ...proposal, projects });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "messages.media.file", (body) => ({ ...(body as object), id })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
