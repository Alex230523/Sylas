import { createLabReport, labReportSchema } from "@/domains/health/dossier";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/medical/lab-reports — nouvelle prise de sang et ses valeurs (connexion récente). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, labReportSchema, 256 * 1024);
    return json({ id: await createLabReport(getPool(), getKeyring(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
