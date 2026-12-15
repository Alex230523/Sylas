import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Profils de déploiement (lot 14, ADR 0043) : une base Compose commune, une
 * surcharge par hôte, et la sauvegarde vers Google Drive par rclone. Lecture
 * des fichiers seulement : la CI démarre la pile et fait la vraie sauvegarde.
 */
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

/** Noms des services déclarés au premier niveau sous `services:` (deux espaces d'indentation). */
function services(compose: string): string[] {
  const block = compose.split(/^services:\s*$/m)[1]?.split(/^\S/m)[0] ?? "";
  return [...block.matchAll(/^ {2}([a-z][a-z0-9-]*):\s*$/gm)].map((m) => m[1]!);
}

describe("surcharges des hôtes", () => {
  const base = services(read("deploy/compose.yaml"));

  it.each(["deploy/compose.local.yaml", "deploy/compose.cloud-lite.yaml", "deploy/compose.ci.yaml"])(
    "%s ne vise que des services de la base",
    (file) => {
      const named = services(read(file));
      expect(named.length).toBeGreaterThan(0);
      for (const name of named) expect(base, `${file} : service « ${name} » inconnu de compose.yaml`).toContain(name);
    },
  );

  it("le profil cloud-lite plafonne la mémoire de la base, du web et du worker", () => {
    const cloud = read("deploy/compose.cloud-lite.yaml");
    for (const name of ["db", "web", "worker"]) expect(cloud).toMatch(new RegExp(`^ {2}${name}:\\n {4}mem_limit: \\d+[mg]$`, "m"));
  });

  it("le profil local passe Tailscale en espace utilisateur, sans périphérique ni privilège réseau", () => {
    const local = read("deploy/compose.local.yaml");
    expect(local).toContain('TS_USERSPACE: "true"');
    expect(local).toContain("devices: !reset []");
    expect(local).toContain("cap_add: !reset []");
  });

  it(".env.example propose les trois hôtes et les deux cibles de sauvegarde", () => {
    const env = read("deploy/.env.example");
    expect(env).toContain("# COMPOSE_FILE=compose.yaml:compose.local.yaml");
    expect(env).toContain("# COMPOSE_FILE=compose.yaml:compose.cloud-lite.yaml");
    expect(env).toContain("# RESTIC_REPOSITORY=rclone:gdrive:sylas-sauvegardes");
    expect(env).toMatch(/^RESTIC_REPOSITORY=sftp:storagebox:\/sylas$/m);
  });
});

describe("sauvegarde vers Google Drive par rclone", () => {
  it("l'image de sauvegarde contient rclone", () => {
    expect(read("deploy/backup/Dockerfile")).toMatch(/apt-get install[^\n]*\brestic rclone\b/);
  });

  it("le service backup reçoit la configuration de rclone en secret, déclarée dans compose.yaml", () => {
    const compose = read("deploy/compose.yaml");
    expect(compose).toContain("secrets: [database_password, restic_password, storagebox_ssh_key, rclone_config]");
    expect(compose).toMatch(/^ {2}rclone_config:\n {4}file: \.\/secrets\/rclone_config$/m);
  });

  it("le démarrage refuse une configuration vide, travaille sur une copie et la transmet à cron", () => {
    const entrypoint = read("deploy/backup/entrypoint.sh");
    expect(entrypoint).toContain('if [[ "${RESTIC_REPOSITORY:-}" == rclone:* ]]; then');
    expect(entrypoint).toContain("if [ ! -s /run/secrets/rclone_config ]; then");
    expect(entrypoint).toContain("export RCLONE_CONFIG=/backups/rclone/rclone.conf");
    expect(entrypoint).toContain("RCLONE_[A-Z_]*");
    // La configuration doit exister AVANT que l'environnement soit écrit pour cron.
    expect(entrypoint.indexOf("export RCLONE_CONFIG")).toBeLessThan(entrypoint.indexOf("install -m 600 /dev/null /etc/sylas-backup.env"));
  });

  it("keys:generate crée le fichier vide, pour que Docker le trouve", () => {
    expect(read("scripts/generate-keys.ts")).toContain('const placeholders = ["rclone_config"];');
  });
});
