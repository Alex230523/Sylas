/**
 * npm run db:local — PostgreSQL 18 embarqué pour le développement, sans Docker.
 *
 * Démarre une base dans .local/postgres (persistante, ignorée par Git) sur
 * 127.0.0.1:5432, avec l'utilisateur et le mot de passe de .env.example.
 * Laisser tourner dans un terminal à part ; Ctrl+C l'arrête proprement.
 * Ne sert JAMAIS en production : sur le NAS, c'est le conteneur `db`.
 */
import EmbeddedPostgres from "embedded-postgres";

const port = Number(process.env.SYLAS_LOCAL_DB_PORT ?? 5432);
const pg = new EmbeddedPostgres({
  databaseDir: process.env.SYLAS_LOCAL_DB_DIR ?? ".local/postgres",
  user: "sylas",
  password: "sylas_local_only",
  port,
  persistent: true,
  authMethod: "scram-sha-256",
  // Même réglage que le NAS (deploy/compose.yaml) : UTF-8 et locale « builtin »
  // indépendante du système, sinon la recherche en français coupe les mots accentués.
  initdbFlags: ["--encoding=UTF8", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"],
  postgresFlags: ["-h", "127.0.0.1"],
  onLog: () => {},
  onError: console.error,
});

await pg.initialise().catch((error) => {
  // Déjà initialisée lors d'un lancement précédent : on continue.
  if (!String(error).includes("exists")) throw error;
});
await pg.start();
const client = pg.getPgClient();
await client.connect();
for (const name of ["sylas", "sylas_test"]) {
  const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!exists.rowCount) await pg.createDatabase(name);
}
await client.end();
console.log(`PostgreSQL 18 local prêt sur 127.0.0.1:${port} (bases sylas et sylas_test, développement uniquement). Ctrl+C pour arrêter.`);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await pg.stop();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
await new Promise(() => {});
