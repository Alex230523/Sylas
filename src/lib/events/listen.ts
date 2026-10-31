import pg from "pg";
import type { Logger } from "../logger";

/**
 * Écoute du canal PostgreSQL `sylas_events` (LISTEN/NOTIFY), avec reconnexion.
 *
 * La migration 0004 envoie un NOTIFY au COMMIT de chaque écriture dans le
 * journal d'événements. Le worker s'en sert pour réagir dans la seconde (par
 * exemple pousser une alerte sur l'iPhone) au lieu d'attendre son prochain tour.
 *
 * Ce n'est qu'un RÉVEIL : la notification ne porte aucune donnée et peut se
 * perdre (connexion coupée, redémarrage de PostgreSQL). Les consommateurs
 * relisent donc aussi le journal à intervalle régulier ; si l'écoute tombe,
 * on se reconnecte avec une attente croissante (1 s, 2 s, 4 s… 60 s au plus).
 */
export type EventListener = { stop(): Promise<void> };

export function listenForEvents(connectionString: string, onWake: () => void, logger: Logger, channel = "sylas_events"): EventListener {
  let client: pg.Client | null = null;
  let stopped = false;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleReconnect = () => {
    if (stopped || retryTimer) return;
    const delay = Math.min(60_000, 1_000 * 2 ** Math.min(attempt, 6));
    attempt++;
    logger.warn("écoute des événements interrompue, nouvelle tentative", { delayMs: delay });
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, delay);
  };

  const connect = async () => {
    if (stopped) return;
    const current = new pg.Client({ connectionString, application_name: "sylas-worker-listen" });
    client = current;
    current.on("notification", () => onWake());
    // Une connexion coupée émet « error » puis « end » : une seule reconnexion suffit.
    current.on("error", () => {});
    current.on("end", () => {
      if (client === current) client = null;
      scheduleReconnect();
    });
    try {
      await current.connect();
      // Le nom du canal est une constante du code, jamais une entrée utilisateur.
      await current.query(`LISTEN ${channel}`);
      attempt = 0;
      logger.info("écoute des événements active", { channel });
      // Des événements ont pu être écrits pendant la coupure : on réveille une fois.
      onWake();
    } catch (error) {
      logger.warn("connexion d'écoute impossible", { error });
      await current.end().catch(() => {});
      if (client === current) client = null;
      scheduleReconnect();
    }
  };

  void connect();

  return {
    async stop() {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      const current = client;
      client = null;
      await current?.end().catch(() => {});
    },
  };
}
