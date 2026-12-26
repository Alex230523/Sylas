import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool, PoolClient } from "@/lib/db";
import { emptyJournal, isMeasured, journalPath, record, requestKind, type SlowJournal } from "@/lib/diagnostics/slow-requests";

/**
 * Journal des pages lentes, côté serveur web : chronomètre chaque réponse et
 * compte ses requêtes SQL. Posé une fois au démarrage (`src/instrumentation.ts`).
 * Tout est rangé sur globalThis : le code de Next et celui des pages sont des
 * modules distincts dans le même processus.
 */
type Measure = { queries: number; dbMs: number; poolWaitMs: number; stallMs: number };
type State = {
  journal: SlowJournal;
  context: AsyncLocalStorage<Measure>;
  active: Set<Measure>;
  installed: boolean;
};

const state = ((globalThis as { __sylasSlow?: State }).__sylasSlow ??= {
  journal: emptyJournal(Date.now()),
  context: new AsyncLocalStorage<Measure>(),
  active: new Set<Measure>(),
  installed: false,
});

export function slowJournal(): SlowJournal {
  return state.journal;
}

/**
 * Chronomètre les réponses du serveur HTTP. Appelé par `register()` : Next ne
 * donne pas de point d'entrée autour d'une requête entière, on écoute donc
 * l'arrivée des requêtes sur le serveur HTTP de Node. Une erreur ici ne doit
 * jamais empêcher de répondre : tout est protégé.
 */
export function installRequestTimer(http: typeof import("node:http")): void {
  if (state.installed) return;
  state.installed = true;
  const emit = http.Server.prototype.emit as (this: unknown, event: string, ...args: unknown[]) => boolean;
  http.Server.prototype.emit = function (this: unknown, event: string, ...args: unknown[]): boolean {
    if (event !== "request") return emit.call(this, event, ...args);
    const request = args[0] as IncomingMessage;
    const response = args[1] as ServerResponse;
    const url = request.url ?? "/";
    if (!isMeasured(url)) return emit.call(this, event, ...args);
    const measure: Measure = { queries: 0, dbMs: 0, poolWaitMs: 0, stallMs: 0 };
    const concurrent = state.active.size;
    const started = performance.now();
    const at = Date.now();
    state.active.add(measure);
    const done = () => {
      if (!state.active.delete(measure)) return;
      try {
        record(state.journal, {
          at,
          method: request.method ?? "GET",
          path: journalPath(url),
          kind: requestKind(url, request.headers),
          status: response.statusCode,
          ms: Math.round(performance.now() - started),
          queries: measure.queries,
          dbMs: Math.round(measure.dbMs),
          poolWaitMs: Math.round(measure.poolWaitMs),
          stallMs: Math.round(measure.stallMs),
          concurrent,
        });
      } catch {
        // Le journal est un confort : il ne casse jamais une réponse.
      }
    };
    response.once("finish", done);
    response.once("close", done);
    return state.context.run(measure, () => emit.call(this, event, ...args));
  } as typeof http.Server.prototype.emit;

  // Blocage du serveur : un minuteur de 100 ms qui arrive en retard dit de combien le processus a été retenu.
  let expected = performance.now() + 100;
  const tick = setInterval(() => {
    const late = performance.now() - expected;
    expected = performance.now() + 100;
    if (late > 50) for (const measure of state.active) measure.stallMs = Math.max(measure.stallMs, late);
  }, 100);
  tick.unref();
}

const TIMED = Symbol.for("sylas.slow.timed");

/**
 * Compte et chronomètre les requêtes du pool web, et l'attente d'une
 * connexion libre. Sans réponse en cours (tâche de fond), rien n'est compté.
 */
export function timePool(pool: Pool): Pool {
  const marked = pool as Pool & { [TIMED]?: true };
  if (marked[TIMED]) return pool;
  marked[TIMED] = true;
  const timed = <T>(run: () => Promise<T>): Promise<T> => {
    const measure = state.context.getStore();
    if (!measure) return run();
    const started = performance.now();
    measure.queries++;
    return run().finally(() => (measure.dbMs += performance.now() - started));
  };
  const query = pool.query.bind(pool) as (...args: unknown[]) => unknown;
  (pool as { query: unknown }).query = (...args: unknown[]) => {
    // Avec un rappel en dernier argument, pg ne rend pas de promesse : on laisse passer sans mesurer.
    if (typeof args.at(-1) === "function") return query(...args);
    return timed(() => query(...args) as Promise<unknown>);
  };
  const connect = pool.connect.bind(pool) as (...args: unknown[]) => Promise<PoolClient>;
  (pool as { connect: unknown }).connect = (...args: unknown[]) => {
    // Avec un rappel, pg ne rend pas de promesse : on laisse passer sans mesurer.
    if (args.length) return connect(...args);
    const measure = state.context.getStore();
    const started = performance.now();
    return connect().then((client) => {
      if (measure) measure.poolWaitMs += performance.now() - started;
      const seen = client as PoolClient & { [TIMED]?: true };
      if (!seen[TIMED]) {
        seen[TIMED] = true;
        const clientQuery = client.query.bind(client) as (...a: unknown[]) => unknown;
        (client as { query: unknown }).query = (...a: unknown[]) =>
          typeof a.at(-1) === "function" ? clientQuery(...a) : timed(() => clientQuery(...a) as Promise<unknown>);
      }
      return client;
    });
  };
  return pool;
}
