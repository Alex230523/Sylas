import { describeStyle, RELATION_LABEL } from "@/domains/writing/style-traits";
import { stylesFor } from "@/domains/writing/style";
import { listContexts } from "@/lib/contexts/contexts";
import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/redaction/style?projet=…&a=adresse — les profils de style utilisables pour cette rédaction, et celui qui
 * convient (ou aucun) ; POST { id, traits?, suspended? } — corriger, suspendre ou reprendre un profil.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = new URL(request.url).searchParams;
    const contextId = params.get("projet") || null;
    const pool = getPool();
    const { styles, suggested } = await stylesFor(pool, { contextId, addresses: params.getAll("a").slice(0, 50) });
    const project = contextId ? ((await listContexts(pool)).find((c) => c.id === contextId)?.label ?? contextId) : "Hors projet";
    return json({
      suggested,
      styles: styles.map((s) => ({
        id: s.id,
        label: `${project}, ${RELATION_LABEL[s.relation].toLowerCase()}`,
        summary: describeStyle(s.traits),
      })),
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "writing.style.update"));
  } catch (error) {
    return failure(error);
  }
}
