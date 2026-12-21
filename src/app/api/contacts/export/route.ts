import { exportPeople } from "@/domains/crm/export";
import { failure } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";
import { exportQuery } from "@/domains/crm/directory-query";

/**
 * GET /api/contacts/export?format=csv|xlsx|vcf|pdf&portee=selection|filtres|tout&… — le fichier, rendu au seul
 * navigateur d'Alex, après une connexion récente (c'est le carnet entier qui peut sortir). Le journal d'audit note
 * le format et le nombre de fiches, jamais un nom.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request, { recentAuth: true });
    const file = await exportPeople(getPool(), exportQuery(new URL(request.url).searchParams), "owner");
    return new Response(new Uint8Array(file.body), {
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
