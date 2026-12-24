import { exportAtlas } from "@/domains/travel/export";
import { failure } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/voyages/export?format=csv|csv-voyages|json|geojson|kml&partage=1 — le fichier, rendu au seul navigateur
 * d'Alex. `partage=1` : la version expurgée (lieux visités, positions arrondies, ni note ni provenance). Le journal
 * d'audit note le format et des comptes, jamais un lieu.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = new URL(request.url).searchParams;
    const file = await exportAtlas(getPool(), { format: params.get("format") ?? "", shared: params.get("partage") === "1" }, "owner");
    return new Response(file.body, {
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.fileName}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
