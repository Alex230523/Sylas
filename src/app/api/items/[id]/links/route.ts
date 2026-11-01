import { z } from "zod";
import { audit } from "@/lib/audit/audit";
import { linkItems, listLinks } from "@/lib/items/links";
import { RELATION_IDS } from "@/lib/items/relations";
import { withTransaction } from "@/lib/db";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET  /api/items/:id/links — liens d'un élément (dans les deux sens)
 * POST /api/items/:id/links — relie cet élément à un autre { toItemId, relation, note? }
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const { id } = await params;
    return json({ links: await listLinks(getPool(), id) });
  } catch (error) {
    return failure(error);
  }
}

const bodySchema = z.object({
  toItemId: z.uuid(),
  relation: z.enum(RELATION_IDS).default("related"),
  note: z.string().trim().max(500).nullish(),
});

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const body = await readJson(request, bodySchema);
    const result = await withTransaction(getPool(), async (client) => {
      const outcome = await linkItems(
        client,
        { fromItemId: id, toItemId: body.toItemId, relation: body.relation, note: body.note },
        "owner",
      );
      if (outcome.created) {
        await audit(client, {
          actor: "owner",
          action: "items.link_created",
          target: outcome.link.id,
          details: { relation: body.relation },
          ...requestMeta(request),
        });
      }
      return outcome;
    });
    return json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
