/**
 * npm run db:check-auth — compare le schéma de la base avec celui qu'attend
 * Better Auth (et ses plugins passkey et twoFactor).
 *
 * À lancer après une mise à jour de better-auth : si la sortie liste des tables
 * ou des colonnes manquantes, écrire une NOUVELLE migration avec le SQL affiché
 * (ne jamais laisser Better Auth modifier la base lui-même).
 */
import pg from "pg";
import { getMigrations } from "better-auth/db/migration";
import { createAuth } from "../src/lib/auth/config";
import { databaseUrl } from "../src/lib/env";

const pool = new pg.Pool({ connectionString: databaseUrl(), application_name: "sylas-check-auth" });
try {
  const auth = createAuth({
    pool,
    baseUrl: new URL("http://localhost:3000"),
    secret: "verification-du-schema-uniquement-0000000000",
    sessionHours: 12,
  });
  const result = await getMigrations(auth.options);
  const sql = await result.compileMigrations();
  const missing = result.toBeCreated.map((t) => t.table);
  const added = result.toBeAdded.map((t) => `${t.table}(${Object.keys(t.fields).join(", ")})`);
  if (!missing.length && !added.length) {
    console.log("Schéma d'authentification conforme à Better Auth.");
  } else {
    console.log("Tables manquantes :", missing.join(", ") || "aucune");
    console.log("Colonnes manquantes :", added.join(", ") || "aucune");
    console.log("\nSQL proposé (à recopier dans une nouvelle migration) :\n");
    console.log(sql);
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
