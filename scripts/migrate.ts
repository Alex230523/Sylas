/**
 * npm run db:migrate   → applique les migrations en attente de db/migrations
 * npm run db:status    → affiche l'état de chaque migration sans rien appliquer
 *
 * Sur le NAS, le service `migrate` de deploy/compose.yaml lance ce script
 * avant de démarrer le web et le worker. Après les migrations, il met les
 * extensions (pgvector…) à la version que fournit l'image.
 */
import { fileURLToPath } from "node:url";
import pg from "pg";
import { databaseUrl } from "../src/lib/env";
import { migrate, migrationStatus, updateExtensions } from "../src/lib/db/migrations";

const directory = fileURLToPath(new URL("../db/migrations/", import.meta.url));
const client = new pg.Client({
  connectionString: databaseUrl(),
  application_name: "sylas-migrate",
  connectionTimeoutMillis: 10_000,
});

await client.connect();
try {
  if (process.argv.includes("--status")) {
    const states = await migrationStatus(client, directory);
    const labels = { applied: "appliquée", pending: "EN ATTENTE", modified: "MODIFIÉE (interdit)", unknown: "inconnue du dépôt" };
    for (const s of states) console.log(`${s.name.padEnd(42)} ${labels[s.state]}`);
    if (states.some((s) => s.state === "modified")) process.exitCode = 1;
  } else {
    const applied = await migrate(client, directory, console.log);
    console.log(applied.length ? `${applied.length} migration(s) appliquée(s).` : "Base à jour, aucune migration en attente.");
    // Après une nouvelle image de PostgreSQL ou de pgvector : la base prend la version de l'extension fournie.
    await updateExtensions(client, console.log);
  }
} finally {
  await client.end();
}
