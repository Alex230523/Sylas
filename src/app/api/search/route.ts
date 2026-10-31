import { kindLabel } from "@/lib/items/kinds";
import { searchItems, searchQuerySchema } from "@/lib/search/search";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/search?q=… — recherche globale de la palette ⌘K (src/lib/search/search.ts). */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const query = searchQuerySchema.parse(params);
    const results = await searchItems(getPool(), query);
    return json({
      results: results.map((r) => ({
        id: r.id,
        kind: r.kind,
        kindLabel: kindLabel(r.kind),
        title: r.title,
        contextLabel: r.context_label,
      })),
    });
  } catch (error) {
    return failure(error);
  }
}
