import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Fausse Open-Meteo (météo du briefing et du cockpit, lot 2), pour les tests
 * d'intégration et de bout en bout : jamais d'appel vers l'extérieur.
 *
 * Elle répond à GET /v1/forecast comme le vrai service, mais seulement pour la
 * latitude attendue (Bruxelles par défaut, le lieu installé par la migration) :
 * une autre latitude, ou `down = true`, donne une erreur 500. On vérifie ainsi
 * que SYLAS envoie bien les coordonnées arrondies, et qu'une panne ne bloque rien.
 */
export class FakeWeather {
  url = "";
  /** Nombre de requêtes reçues (pour vérifier le cache de 30 minutes). */
  calls = 0;
  /** Service en panne : toutes les réponses sont des erreurs 500. */
  down = false;
  expectedLatitude = "50.85";
  private server: Server | null = null;

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      this.calls++;
      const url = new URL(req.url ?? "/", "http://localhost");
      if (this.down || url.pathname !== "/v1/forecast" || url.searchParams.get("latitude") !== this.expectedLatitude) {
        res.writeHead(500);
        return res.end();
      }
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date());
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          current: { time: `${today}T07:00`, temperature_2m: 6.6, weather_code: 3, wind_speed_10m: 14.2 },
          // Prévision horaire (plan unique 08) : pluie l'après-midi, comme le reste de la journée.
          ...(url.searchParams.get("hourly")
            ? {
                hourly: {
                  time: Array.from({ length: 24 }, (_, h) => `${today}T${String(h).padStart(2, "0")}:00`),
                  temperature_2m: Array.from({ length: 24 }, (_, h) => (h < 12 ? 4 : 8)),
                  weather_code: Array.from({ length: 24 }, (_, h) => (h < 12 ? 3 : 61)),
                  precipitation_probability: Array.from({ length: 24 }, (_, h) => (h < 12 ? 10 : 70)),
                },
              }
            : {}),
          daily: {
            time: [today],
            weather_code: [61],
            temperature_2m_max: [8.4],
            temperature_2m_min: [3.1],
            precipitation_probability_max: [80],
          },
        }),
      );
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }
}
