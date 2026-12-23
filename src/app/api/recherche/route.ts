import { z } from "zod";
import { AppError } from "@/lib/errors";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { localDate } from "@/lib/time";
import { interpret, parsePlan } from "@/domains/search/interpret";
import { runSearch } from "@/domains/search/universal";
import { allowRequest } from "@/server/rate-limit";
import { failure, json } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/recherche?q=…[&plan={…}] — recherche universelle (Communication V7, 12.3 et C3) : la question est
 * interprétée en filtres (ou le plan modifié à l'écran est relu), puis seule cette recherche structurée s'exécute.
 * Lecture seule ; rien n'est modifié ni envoyé, et aucune IA n'est appelée.
 */
export const dynamic = "force-dynamic";

const query = z.object({ q: z.string().trim().max(300).default(""), plan: z.string().max(4000).optional() });

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    if (!allowRequest("recherche", 60, 60_000)) throw new AppError("RATE_LIMITED", "trop de recherches en une minute");
    const url = new URL(request.url);
    const { q, plan: raw } = query.parse({ q: url.searchParams.get("q") ?? "", plan: url.searchParams.get("plan") ?? undefined });
    const pool = getPool();
    const contexts = (await listContexts(pool)).filter(isProjectContext).map((c) => ({ id: c.id, label: c.label }));
    let plan = null;
    if (raw) {
      try {
        plan = parsePlan(JSON.parse(raw));
      } catch {
        throw new AppError("INVALID_INPUT", "filtres illisibles");
      }
    }
    plan ??= q ? interpret(q, localDate(), contexts) : null;
    if (!plan) throw new AppError("INVALID_INPUT", "pose une question ou tape des mots à chercher");
    return json(await runSearch(pool, getKeyring(), plan, contexts), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
