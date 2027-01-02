import { z } from "zod";
import type { RouteMode, RouteSource } from "../domains/calendar/routes";

/**
 * API Routes de Google (lot 2 de « Trajets et lieux », ADR 0086) : la durée et la distance d'un itinéraire entre
 * deux adresses. Appelée par le serveur seulement, avec la clé qu'Alex a branchée.
 *
 * On n'envoie que deux adresses et un moyen de transport, et on ne demande que la durée et la distance (masque
 * de champs). Aucune option « Pro » ou « Enterprise » (trafic en direct, péages, deux-roues motorisés) : chaque
 * appel reste dans la catégorie « Essentials » (docs/VEILLE-LEGALE.md). La clé n'apparaît dans aucun message.
 */
export const GOOGLE_ROUTES_URL = "https://routes.googleapis.com";
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 256 * 1024;

export class GoogleRoutesError extends Error {
  constructor(
    message: string,
    /** `auth` : clé refusée ; `quota` : Google limite ; `unavailable` : panne ou réponse illisible. */
    readonly reason: "auth" | "quota" | "unavailable",
  ) {
    super(message);
    this.name = "GoogleRoutesError";
  }
}

const TRAVEL_MODES: Record<RouteMode, string> = { transit: "TRANSIT", bike: "BICYCLE", walk: "WALK", car: "DRIVE" };

const responseSchema = z.object({
  routes: z
    .array(z.object({ duration: z.string().regex(/^[0-9]+(\.[0-9]+)?s$/), distanceMeters: z.number().int().nonnegative().optional() }))
    .default([]),
});

export function createGoogleRoutesClient(options: { apiKey: string; baseUrl?: string; fetch?: typeof fetch }): RouteSource {
  const base = (options.baseUrl ?? GOOGLE_ROUTES_URL).replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  return {
    async estimate({ origin, destination, mode }) {
      let response: Response;
      try {
        response = await doFetch(`${base}/directions/v2:computeRoutes`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": options.apiKey,
            "x-goog-fieldmask": "routes.duration,routes.distanceMeters",
          },
          body: JSON.stringify({
            origin: { address: origin },
            destination: { address: destination },
            travelMode: TRAVEL_MODES[mode],
            // Sans trafic en direct : c'est ce qui garde l'appel en « Essentials ».
            ...(mode === "car" ? { routingPreference: "TRAFFIC_UNAWARE" } : {}),
            languageCode: "fr",
            units: "METRIC",
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
          redirect: "error",
        });
      } catch {
        throw new GoogleRoutesError("Google ne répond pas", "unavailable");
      }
      if (response.status === 401 || response.status === 403) throw new GoogleRoutesError("Google refuse cette clé", "auth");
      if (response.status === 429) throw new GoogleRoutesError("Google limite les appels pour le moment", "quota");
      if (!response.ok) throw new GoogleRoutesError(`Google a répondu ${response.status}`, "unavailable");
      const text = await response.text();
      if (text.length > MAX_BYTES) throw new GoogleRoutesError("réponse de Google trop longue", "unavailable");
      let parsed;
      try {
        parsed = responseSchema.safeParse(JSON.parse(text));
      } catch {
        throw new GoogleRoutesError("réponse de Google illisible", "unavailable");
      }
      if (!parsed.success) throw new GoogleRoutesError("réponse de Google illisible", "unavailable");
      const route = parsed.data.routes[0];
      // Aucun itinéraire (adresse introuvable, pas de transport entre les deux) : ce n'est pas une panne.
      if (!route) return null;
      const seconds = Math.round(Number(route.duration.slice(0, -1)));
      return seconds > 0 ? { seconds, meters: route.distanceMeters ?? null } : null;
    },
  };
}
