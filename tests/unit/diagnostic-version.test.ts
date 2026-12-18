import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * deploy/diagnostic-version.sh (plan unique, étape 05) : lecture seule, sans
 * secret. Le script tourne ici contre de faux `docker` et `curl`, dans un dépôt
 * jetable dont le main de GitHub est un dépôt nu local.
 */
const SCRIPT = new URL("../../deploy/diagnostic-version.sh", import.meta.url);
const source = readFileSync(SCRIPT, "utf8");
// Le code seulement : les commentaires citent justement ce qui est interdit.
const code = source
  .split("\n")
  .filter((l) => !l.trim().startsWith("#"))
  .join("\n");

describe("diagnostic-version.sh — interdits", () => {
  it("est un script bash valide", () => {
    expect(spawnSync("bash", ["-n", SCRIPT.pathname]).status).toBe(0);
  });

  it("ne redémarre, ne construit, ne télécharge ni ne purge rien", () => {
    const forbidden = [
      /docker compose (up|down|restart|stop|start|build|pull|rm|run|kill|config)\b/,
      /docker (rm|rmi|stop|kill|restart|system|volume|image prune|container)\b/,
      /\bgit (fetch|pull|checkout|reset|stash|clean|push)\b(?![^\n]*echo)/,
      /\brm -/,
    ];
    // Les commandes de retour arrière sont IMPRIMÉES pour Alex, jamais exécutées : on retire les echo.
    const executed = code
      .split("\n")
      .filter((l) => !/^\s*echo /.test(l))
      .join("\n");
    for (const pattern of forbidden) expect(executed, String(pattern)).not.toMatch(pattern);
  });

  it("n'écrit pas dans la base et ne lit aucun secret", () => {
    expect(code).toContain("default_transaction_read_only=on");
    expect(code).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/);
    expect(code).not.toMatch(/secrets|printenv|docker inspect/);
    // De deploy/.env, une seule ligne est lue : SYLAS_DOMAIN.
    expect([...code.matchAll(/\.env"/g)].length).toBe(2);
    expect(code).toMatch(/grep -E '\^SYLAS_DOMAIN='/);
  });
});

describe("diagnostic-version.sh — comparaison", () => {
  let root: string;
  let repo: string;
  let fakeBin: string;
  let sha: string;

  const run = (env: Record<string, string>) =>
    execFileSync("bash", [join(repo, "deploy/diagnostic-version.sh")], {
      // Un environnement minimal, exprès : rien de celui des tests (ni secret) ne doit atteindre le script.
      env: { PATH: `${fakeBin}:${process.env.PATH}`, LANG: "C.UTF-8", HOME: root, ...env } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
  const rowOf = (output: string, label: string) => output.split("\n").find((l) => l.startsWith(label)) ?? "";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "sylas-diag-"));
    repo = join(root, "app");
    fakeBin = join(root, "bin");
    for (const dir of ["deploy", "db/migrations", "public"]) mkdirSync(join(repo, dir), { recursive: true });
    mkdirSync(fakeBin);
    copyFileSync(SCRIPT, join(repo, "deploy/diagnostic-version.sh"));
    for (const name of ["0001_debut.sql", "0049_casquettes.sql", "0050_expediteurs.sql"])
      writeFileSync(join(repo, "db/migrations", name), "");
    writeFileSync(join(repo, "public/sw.js"), "// service worker\n");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    git("-c", "user.name=Essai", "-c", "user.email=essai@example.test", "add", ".");
    git("-c", "user.name=Essai", "-c", "user.email=essai@example.test", "commit", "-qm", "essai");
    execFileSync("git", ["clone", "-q", "--bare", repo, join(root, "origin.git")]);
    git("remote", "add", "origin", join(root, "origin.git"));
    sha = git("rev-parse", "--short", "HEAD");
    // Après le commit : .env n'est jamais dans Git, et sa ligne secrète ne doit jamais ressortir.
    writeFileSync(join(repo, "deploy/.env"), "SYLAS_DOMAIN=sylas.example.test\nSYLAS_ESSAI_SECRET=ne-jamais-afficher\n");

    writeFileSync(
      join(fakeBin, "docker"),
      `#!/usr/bin/env bash
case "$*" in
  info) exit 0 ;;
  "compose ps"*) printf 'db pgvector running\\nweb sylas-web:%s running\\nworker sylas-worker:%s running\\n' "$FAKE_WEB" "$FAKE_WORKER" ;;
  "image inspect"*) echo 2026-12-18T09:00:00Z ;;
  "compose exec"*)
    query="\${@: -1}"
    case "$*" in *default_transaction_read_only=on*) ;; *) echo "écriture possible" >&2; exit 9 ;; esac
    case "$query" in
      *schema_migrations*) printf '0001_debut.sql\\n0049_casquettes.sql\\n' ;;
      *worker_heartbeats*) echo "$FAKE_WORKER" ;;
      *module_settings*) echo "streameo" ;;
      *finance_budgets*) echo "présents" ;;
    esac ;;
  *) echo "commande docker inattendue : $*" >&2; exit 9 ;;
esac
`,
    );
    writeFileSync(
      join(fakeBin, "curl"),
      `#!/usr/bin/env bash
case "$*" in
  *localhost:3000*) printf 000 ;;
  *"%{http_code}"*) printf 200 ;;
  *sw.js*) printf '%s' "$FAKE_SW" ;;
esac
`,
    );
    chmodSync(join(fakeBin, "docker"), 0o755);
    chmodSync(join(fakeBin, "curl"), 0o755);
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("relève une migration en attente et un worker en retard, sans afficher de secret", () => {
    const output = run({ FAKE_WEB: sha, FAKE_WORKER: "0000000", FAKE_SW: "// service worker\n" });
    expect(rowOf(output, "Code ↔ main de GitHub")).toMatch(/conforme$/);
    expect(rowOf(output, "Image web lancée")).toMatch(/running.*conforme$/);
    expect(rowOf(output, "Worker lancé")).toMatch(/0000000.*ÉCART$/);
    expect(rowOf(output, "Migrations de la base")).toMatch(/3, dernière 0050.*2, dernière 0049.*ÉCART$/);
    expect(output).toContain("en attente : 0050_expediteurs");
    expect(rowOf(output, "Migrations 0049 et suivantes")).toMatch(/manquantes : 0050.*ÉCART$/);
    expect(rowOf(output, "Modules coupés")).toContain("streameo");
    expect(rowOf(output, "Budgets (finances)")).toMatch(/présents.*conforme$/);
    expect(rowOf(output, "Instance Tailscale")).toMatch(/200.*conforme$/);
    expect(rowOf(output, "Service worker servi")).toMatch(/conforme$/);
    expect(output).toContain("~/SYLAS/app/deploy/mettre-a-jour.sh");
    expect(output).toContain(`git checkout ${sha}`);
    expect(output).not.toContain("ne-jamais-afficher");
  });

  it("voit un service worker servi différent du code de la machine", () => {
    const output = run({ FAKE_WEB: sha, FAKE_WORKER: sha, FAKE_SW: "// ancienne version\n" });
    expect(rowOf(output, "Worker lancé")).toMatch(/conforme$/);
    expect(rowOf(output, "Service worker servi")).toMatch(/ÉCART$/);
  });

  it("dit « inconnu » sans Docker, au lieu de conclure", () => {
    // Un docker présent mais sans démon (Docker Desktop fermé) : le vrai docker de la CI ne doit pas répondre à sa place.
    writeFileSync(join(fakeBin, "docker"), "#!/usr/bin/env bash\nexit 1\n");
    const output = run({ FAKE_SW: "// service worker\n" });
    expect(rowOf(output, "Image web lancée")).toMatch(/Docker inaccessible.*inconnu$/);
    expect(rowOf(output, "Migrations de la base")).toMatch(/inconnu$/);
  });
});
