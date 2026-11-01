import { audit } from "@/lib/audit/audit";
import { withTransaction } from "@/lib/db";
import { unlinkItems } from "@/lib/items/links";
import { assertSameOrigin, failure, json, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** DELETE /api/links/:id — retire un lien entre deux éléments. */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const link = await withTransaction(getPool(), async (client) => {
      const deleted = await unlinkItems(client, id, "owner");
      await audit(client, {
        actor: "owner",
        action: "items.link_deleted",
        target: id,
        details: { relation: deleted.relation },
        ...requestMeta(request),
      });
      return deleted;
    });
    return json({ link });
  } catch (error) {
    return failure(error);
  }
}
