import pg from "pg";

/**
 * Accès à PostgreSQL, sans ORM (ADR 0003).
 *
 * Toutes les fonctions du cœur reçoivent la connexion en paramètre (`db`) :
 * un `Pool` pour une lecture simple, un `PoolClient` quand elles s'exécutent
 * dans une transaction ouverte par l'appelant. Elles restent ainsi testables
 * et réutilisables par le web, le worker et les scripts.
 *
 * Les requêtes sont toujours paramétrées ($1, $2…), jamais construites par
 * concaténation de valeurs.
 */
export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;
export type Queryable = pg.Pool | pg.PoolClient;

// Les colonnes bigint (identifiants de journaux) arrivent en texte par défaut :
// on les garde en texte côté TypeScript pour ne jamais perdre de précision.
// Les timestamptz deviennent des Date (comportement par défaut de pg).

export type PoolOptions = {
  connectionString: string;
  /** Nom visible dans pg_stat_activity : sylas-web, sylas-worker, sylas-migrate… */
  applicationName: string;
  max?: number;
};

export function createPool(options: PoolOptions): Pool {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    application_name: options.applicationName,
    max: options.max ?? 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    // Une requête ne doit jamais bloquer le cockpit ou le worker indéfiniment.
    statement_timeout: 15_000,
    // Une transaction oubliée ne doit pas retenir des verrous.
    idle_in_transaction_session_timeout: 30_000,
  });
  // Une connexion inactive coupée par le serveur ne doit pas faire planter le processus.
  pool.on("error", () => {});
  return pool;
}

/**
 * Exécute `work` dans une transaction. COMMIT si tout réussit, ROLLBACK sinon
 * (l'erreur est relancée). Si `db` est déjà un client de transaction, `work`
 * s'exécute simplement dedans : les fonctions du cœur peuvent s'appeler les
 * unes les autres sans ouvrir de transactions imbriquées.
 */
export async function withTransaction<T>(db: Queryable, work: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!isPool(db)) return work(db);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export function isPool(db: Queryable): db is Pool {
  return db instanceof pg.Pool;
}

/** Première ligne d'un résultat, ou `undefined`. */
export async function one<T extends pg.QueryResultRow>(db: Queryable, text: string, values: unknown[] = []): Promise<T | undefined> {
  const result = await db.query<T>(text, values);
  return result.rows[0];
}

/** Toutes les lignes d'un résultat. */
export async function many<T extends pg.QueryResultRow>(db: Queryable, text: string, values: unknown[] = []): Promise<T[]> {
  const result = await db.query<T>(text, values);
  return result.rows;
}
