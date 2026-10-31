/**
 * npm run owner:recovery -- --confirmer [--nouveau-mot-de-passe]
 *
 * ACCÈS D'URGENCE, depuis la console du NAS uniquement (pas d'équivalent web) :
 *   cd deploy && docker compose run --rm worker npm run owner:recovery -- --confirmer --nouveau-mot-de-passe
 *
 * Supprime passkeys et second facteur, ferme toutes les sessions et, avec
 * --nouveau-mot-de-passe, remplace le mot de passe (saisi deux fois, sans
 * écho à l'écran). Tout est expliqué dans docs/runbooks/acces-d-urgence.md
 * et le cœur dans src/lib/auth/recovery.ts.
 */
import pg from "pg";
import { databaseUrl } from "../src/lib/env";
import { resetOwnerSecurity } from "../src/lib/auth/recovery";

if (!process.argv.includes("--confirmer")) {
  console.error("Accès d'urgence : supprime passkeys, second facteur et sessions du propriétaire.");
  console.error("Relancer avec --confirmer (et --nouveau-mot-de-passe pour changer aussi le mot de passe).");
  console.error("Procédure complète : docs/runbooks/acces-d-urgence.md");
  process.exit(2);
}

/** Lit une saisie au clavier sans l'afficher (terminal interactif requis). */
function readHidden(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return Promise.reject(new Error("terminal interactif requis : lancer docker compose run SANS l'option -T"));
  }
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error?: Error) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return finish();
        if (char === "\u0003") return finish(new Error("annulé"));
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    stdin.on("data", onData);
  });
}

let newPassword: string | undefined;
if (process.argv.includes("--nouveau-mot-de-passe")) {
  newPassword = await readHidden("Nouveau mot de passe (12 caractères minimum) : ");
  if ((await readHidden("Le retaper : ")) !== newPassword) {
    console.error("Les deux saisies diffèrent : rien n'a été modifié.");
    process.exit(1);
  }
}

const pool = new pg.Pool({ connectionString: databaseUrl(), application_name: "sylas-owner-recovery", max: 1 });
try {
  const result = await resetOwnerSecurity(pool, { newPassword });
  console.log(`Sécurité remise à zéro pour ${result.email} :`);
  console.log(`- ${result.passkeysRemoved} passkey(s) supprimée(s), second facteur TOTP désactivé`);
  console.log(`- ${result.sessionsClosed} session(s) fermée(s)`);
  console.log(result.passwordChanged ? "- mot de passe remplacé" : "- mot de passe inchangé");
  console.log("Ensuite : se connecter avec email + mot de passe, puis Réglages › Sécurité (passkey + TOTP).");
} catch (error) {
  console.error(`Échec, rien n'a été modifié : ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
