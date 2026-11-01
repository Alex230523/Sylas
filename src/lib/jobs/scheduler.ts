import type { Logger } from "../logger";

/**
 * Planificateur minimal du worker : chaque tâche tourne à intervalle fixe,
 * jamais deux fois en même temps (si la précédente n'est pas finie, on saute
 * ce tour). Une erreur est journalisée sans arrêter les autres tâches.
 *
 * Un déclenchement explicite (`trigger`, ex. réveil LISTEN/NOTIFY) qui arrive
 * PENDANT une exécution n'est pas perdu : la tâche repasse une fois juste
 * après, pour traiter ce qui a été écrit entre-temps.
 *
 * Volontairement simple : pas de cron, pas de file de messages. Les besoins
 * du lot 2 (règles d'automatisation) s'appuieront sur le journal
 * d'événements, pas sur ce planificateur.
 */
export type Job = {
  name: string;
  everyMs: number;
  run: () => Promise<void>;
  /** Exécuter aussi au démarrage (par défaut oui). */
  runAtStart?: boolean;
};

export type Scheduler = {
  start(): void;
  /** Déclenche une tâche tout de suite (ex. réveil par LISTEN/NOTIFY), ou juste après celle en cours. */
  trigger(name: string): Promise<void>;
  /** Arrête les minuteries et attend la fin des tâches en cours. */
  stop(): Promise<void>;
};

export function createScheduler(jobs: Job[], logger: Logger): Scheduler {
  const running = new Map<string, Promise<void>>();
  const rerun = new Set<string>();
  const timers: ReturnType<typeof setInterval>[] = [];
  let stopped = false;

  const execute = (job: Job, requested = false): Promise<void> => {
    if (stopped) return Promise.resolve();
    const current = running.get(job.name);
    if (current) {
      if (requested) rerun.add(job.name);
      return current;
    }
    const started = Date.now();
    const promise = job
      .run()
      .then(() => logger.debug("tâche terminée", { job: job.name, ms: Date.now() - started }))
      .catch((error: unknown) => logger.error("tâche en échec", { job: job.name, error }))
      .finally(() => {
        running.delete(job.name);
        if (rerun.delete(job.name)) void execute(job);
      });
    running.set(job.name, promise);
    return promise;
  };

  return {
    start() {
      for (const job of jobs) {
        if (job.runAtStart !== false) void execute(job);
        timers.push(setInterval(() => void execute(job), job.everyMs));
      }
    },
    async trigger(name) {
      const job = jobs.find((j) => j.name === name);
      if (job) await execute(job, true);
    },
    async stop() {
      stopped = true;
      for (const timer of timers) clearInterval(timer);
      await Promise.allSettled([...running.values()]);
    },
  };
}
