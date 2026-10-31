import { healthThresholds } from "@/lib/env";
import { checkWorker } from "@/lib/system/health";
import { getPool } from "@/server/runtime";

/**
 * GET /api/health — état minimal, SANS authentification, pour le contrôle de
 * santé Docker et pour Uptime Kuma. Ne révèle aucune donnée : seulement
 * « ok » ou non pour la base et le worker.
 *  - 200 { status: "ok", database: "ok", worker: "ok" | "stale" }
 *  - 503 { status: "unavailable" } si la base ne répond pas
 * Uptime Kuma peut surveiller le mot-clé "worker":"ok" pour détecter un worker arrêté.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const pool = getPool();
    await pool.query("SELECT 1");
    const worker = await checkWorker(pool, healthThresholds().workerMaxSilenceSeconds);
    return Response.json({ status: "ok", database: "ok", worker: worker.status === "ok" ? "ok" : "stale" }, { headers });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
