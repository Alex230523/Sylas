/**
 * npm run owner:status — état du compte du propriétaire, sans rien modifier :
 * compte créé ?, second facteur, nombre de passkeys, sessions actives,
 * dernières connexions (journal d'audit). Utile pendant la recette sur le NAS :
 *   docker compose run --rm worker npm run owner:status
 */
import pg from "pg";
import { databaseUrl } from "../src/lib/env";

const client = new pg.Client({ connectionString: databaseUrl(), application_name: "sylas-owner-status" });
await client.connect();
try {
  const owner = (
    await client.query<{ id: string; name: string; email: string; two_factor: boolean | null; created: Date }>(
      `SELECT id, name, email, "twoFactorEnabled" AS two_factor, "createdAt" AS created FROM "user" WHERE role = 'owner'`,
    )
  ).rows[0];
  if (!owner) {
    console.log("Aucun compte : ouvrir /installation avec SYLAS_SETUP_TOKEN.");
  } else {
    const passkeys = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM passkey WHERE "userId" = $1`, [owner.id])).rows[0]!
      .n;
    const sessions = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM session WHERE "expiresAt" > now()`)).rows[0]!.n;
    const lastSignIns = (
      await client.query<{ at: Date; details: { method?: string }; ip_address: string | null }>(
        `SELECT at, details, ip_address FROM audit_log WHERE action = 'auth.session_created' ORDER BY at DESC LIMIT 3`,
      )
    ).rows;
    console.log(`Propriétaire : ${owner.name} <${owner.email}>, créé le ${owner.created.toISOString()}`);
    console.log(`Second facteur (TOTP) : ${owner.two_factor ? "actif" : "INACTIF"}`);
    console.log(`Passkeys : ${passkeys}`);
    console.log(`Sessions actives : ${sessions}`);
    for (const s of lastSignIns) console.log(`Connexion : ${s.at.toISOString()} · ${s.details.method ?? "?"} · ${s.ip_address ?? "?"}`);
    if (!owner.two_factor || passkeys === 0) console.log("→ Sécurité incomplète : terminer dans Réglages › Sécurité.");
  }
} finally {
  await client.end();
}
