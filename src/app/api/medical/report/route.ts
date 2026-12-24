import { audit } from "@/lib/audit/audit";
import { AppError } from "@/lib/errors";
import { localDate } from "@/lib/time";
import { isReportPeriod, loadHealthReport, reportToCsv } from "@/domains/health/report";
import { failure } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/medical/report?periode=semaine|mois&format=csv|json — le rapport de suivi en fichier, rendu au seul
 * navigateur d'Alex après une connexion récente (ADR 0061). Jamais mis en cache ; l'audit note la période et le
 * format, jamais une valeur. Le fichier n'est rangé nulle part dans SYLAS (ni Documents, ni recherche).
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request, { recentAuth: true });
    const params = new URL(request.url).searchParams;
    const period = params.get("periode") ?? "semaine";
    const format = params.get("format") ?? "csv";
    if (!isReportPeriod(period) || (format !== "csv" && format !== "json"))
      throw new AppError("INVALID_INPUT", "période ou format inconnu");
    const pool = getPool();
    const report = await loadHealthReport(pool, getKeyring(), period, localDate());
    await audit(pool, { actor: "owner", action: "health.report_exported", target: "sante", details: { period, format } });
    const body = format === "csv" ? reportToCsv(report) : JSON.stringify(report, null, 2);
    return new Response(body, {
      headers: {
        "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="sylas-sante-${period}-${report.to}.${format}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
