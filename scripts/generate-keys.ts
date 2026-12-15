/**
 * npm run keys:generate                      → affiche des secrets neufs (à coller dans .env.local)
 * npm run keys:generate -- --files <dossier> → écrit un fichier par secret, pour le NAS (deploy/secrets)
 *
 * Secrets produits :
 * - BETTER_AUTH_SECRET     signature des sessions + chiffrement du TOTP (ne plus jamais changer)
 * - SYLAS_ENCRYPTION_KEYS  trousseau du chiffrement des champs sensibles (ADR 0007)
 * - SYLAS_SETUP_TOKEN      jeton de l'écran d'installation (usage unique)
 * - VAPID_*                clés des notifications push
 * - DATABASE_PASSWORD      mot de passe PostgreSQL (fichier seulement, pour le NAS)
 * - RESTIC_PASSWORD        mot de passe du dépôt de sauvegarde (fichier seulement)
 * - PAPERLESS_DB_PASSWORD  mot de passe de la base de Paperless-ngx (lot 3, fichier seulement)
 * - PAPERLESS_SECRET_KEY   clé de Paperless-ngx (sessions, lot 3, fichier seulement)
 * - rclone_config          créé VIDE (lot 14) : la configuration de rclone pour Google Drive, à remplir
 *
 * Droits sur le NAS : dossier 700 (seul l'administrateur y entre), fichiers 644.
 * Docker monte chaque fichier tel quel dans /run/secrets ; les conteneurs web
 * et worker tournent sous l'utilisateur « node » (uid 1000), qui doit pouvoir
 * les lire. Le dossier fermé empêche les autres comptes du NAS d'y accéder.
 *
 * Copier aussi chaque secret dans le gestionnaire de mots de passe (Bitwarden) :
 * sans BETTER_AUTH_SECRET, SYLAS_ENCRYPTION_KEYS et RESTIC_PASSWORD, une
 * sauvegarde ne peut pas être restaurée (docs/runbooks/cles-et-secrets.md).
 */
import { randomBytes } from "node:crypto";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { generateVAPIDKeys } from "web-push";
import { generateKey } from "../src/lib/crypto/field-encryption";

const now = new Date();
const keyId = `k${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const vapid = generateVAPIDKeys();
const token = (bytes: number) => randomBytes(bytes).toString("base64url");

const secrets: Record<string, string> = {
  better_auth_secret: token(48),
  sylas_encryption_keys: `${keyId}:${generateKey()}`,
  sylas_setup_token: token(24),
  vapid_private_key: vapid.privateKey,
  database_password: token(32),
  restic_password: token(48),
  // Lot 3 · Paperless-ngx (profil Docker « documents »). Relancer keys:generate sur un NAS déjà
  // installé n'ajoute que ces deux fichiers : les secrets existants ne sont jamais écrasés.
  paperless_db_password: token(32),
  paperless_secret_key: token(48),
  immich_db_password: token(32),
};

// Lot 14 : fichiers à remplir plus tard, créés vides pour que Docker les trouve
// (la configuration de rclone pour Google Drive, docs/runbooks/sauvegarde-google-drive.md).
const placeholders = ["rclone_config"];

const filesIndex = process.argv.indexOf("--files");
if (filesIndex !== -1) {
  const directory = process.argv[filesIndex + 1];
  if (!directory) {
    console.error("Usage : npm run keys:generate -- --files <dossier>");
    process.exit(1);
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  let wroteVapid = false;
  for (const [name, value] of Object.entries(secrets)) {
    // wx : ne jamais écraser un secret existant (le perdre rendrait des données illisibles).
    const written = await writeFile(path.join(directory, name), value + "\n", { mode: 0o644, flag: "wx" }).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
        console.warn(`Conservé (existe déjà) : ${name}`);
        return false;
      },
    );
    if (name === "vapid_private_key") wroteVapid = written;
  }
  for (const name of placeholders) {
    await writeFile(path.join(directory, name), "", { mode: 0o644, flag: "wx" }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
  }
  console.log(`Secrets écrits dans ${directory} (dossier 700, fichiers 644).`);
  if (wroteVapid) console.log(`VAPID_PUBLIC_KEY=${vapid.publicKey}`);
  else console.log("Clé VAPID existante conservée : garder la VAPID_PUBLIC_KEY déjà présente dans deploy/.env.");
  console.log("Prochaine étape : le runbook d'installation de l'hôte (Mac, serveur ou NAS) ; copier aussi ces secrets dans Bitwarden.");
} else {
  console.log(`BETTER_AUTH_SECRET=${secrets.better_auth_secret}`);
  console.log(`SYLAS_ENCRYPTION_KEYS=${secrets.sylas_encryption_keys}`);
  console.log(`SYLAS_SETUP_TOKEN=${secrets.sylas_setup_token}`);
  console.log(`VAPID_PUBLIC_KEY=${vapid.publicKey}`);
  console.log(`VAPID_PRIVATE_KEY=${secrets.vapid_private_key}`);
}
