import { fetchWeather } from "@/domains/assistant/weather";
import { readFiche } from "@/domains/cockpit/fiches";
import { getAiSettings } from "@/ai/settings";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { weatherBaseUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { parseFicheRef } from "@/lib/fiche";
import { localDate } from "@/lib/time";
import { failure, json } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/aujourdhui/fiches/:ref — la fenêtre d'un élément, relue à l'ouverture (plans uniques 18 à 20) :
 * `evenement:<id>[@<début ISO>]`, `tache:<id>`, `mail:<id>`, `colis:<id>`, `anniversaire:<id>`, `voyage:<id>`,
 * `seance:<jour>`, `prises:<jour>T<heure>`. Lecture seule ; un module coupé répond 403, un élément disparu 404.
 * Le détail médical (kiné, prises, forme du jour) ne se lit qu'avec une reconfirmation de moins de 30 minutes,
 * et la fiche dit jusqu'à quand il reste affiché. Réservé à Alex : un proche n'a pas de fil.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ ref: string }> }) {
  try {
    const session = await requireOwnerApi(request);
    const ref = parseFicheRef(decodeURIComponent((await params).ref));
    if (!ref) throw new AppError("INVALID_INPUT", "fiche inconnue");
    const pool = getPool();
    const recent = isRecentAuth(session.sessionCreatedAt);
    const fiche = await readFiche(pool, ref, localDate(), {
      keyring: recent ? getKeyring() : null,
      healthUntil: recent ? new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000) : null,
      weather: async () => fetchWeather((await getAiSettings(pool)).weather, { baseUrl: weatherBaseUrl() }),
    });
    return json({ fiche });
  } catch (error) {
    return failure(error);
  }
}
