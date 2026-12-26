import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TRANSCRIPTION_MODELS } from "@/lib/env";

/**
 * Versions des images qui doivent rester alignées.
 *
 * La sauvegarde (pg_dump, image deploy/backup) doit avoir EXACTEMENT la même
 * version de PostgreSQL et de pgvector que la base : en décembre 2026, une base
 * en 0.8.7 sauvegardée par une image en 0.8.6 donnait un dump impossible à
 * restaurer. Dependabot propose ces mises à jour dans des pull requests
 * séparées : ce test dit clairement de les fusionner ensemble.
 */
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("images épinglées", () => {
  it("utilise la même image PostgreSQL + pgvector partout (dev, NAS, sauvegarde, CI)", () => {
    const files = ["compose.yaml", "deploy/compose.yaml", "deploy/backup/Dockerfile", ".github/workflows/ci.yml"];
    const found = files.flatMap((file) => [...read(file).matchAll(/pgvector\/pgvector:([\w.-]+)/g)].map((m) => `${file} → ${m[1]}`));
    expect(found.length).toBeGreaterThanOrEqual(files.length);
    const tags = new Set(found.map((f) => f.split(" → ")[1]));
    expect(tags.size, `images pgvector différentes, à aligner dans la même pull request :\n${found.join("\n")}`).toBe(1);
  });

  it("utilise la même version d'Actual Budget pour le serveur du NAS, l'API du worker et le serveur des tests", () => {
    // Un budget ouvert par une version plus récente ne se lit plus avec l'API (« out-of-sync-migrations ») :
    // Dependabot propose l'image et les paquets dans des pull requests séparées, à fusionner ensemble.
    const image = /actualbudget\/actual-server:([\w.-]+)/.exec(read("deploy/compose.yaml"))?.[1];
    const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    expect(image, "deploy/compose.yaml : actualbudget/actual-server:<version>").toBeDefined();
    expect(pkg.dependencies["@actual-app/api"]).toBe(image);
    expect(pkg.devDependencies["@actual-app/sync-server"]).toBe(image);
    // Version affichée dans Réglages › Finances, comparée à celle du serveur.
    expect(/ACTUAL_API_VERSION = "([\w.-]+)"/.exec(read("src/connectors/finance-accounts.ts"))?.[1]).toBe(image);
  });

  it("garde le serveur et l'IA d'Immich à la même version, épinglée (lot 6)", () => {
    // Immich publie ses deux images ensemble : une version différente casse la recherche et les visages.
    const compose = read("deploy/compose.yaml");
    const server = /immich-app\/immich-server:(v[\w.-]+)/.exec(compose)?.[1];
    const ml = /immich-app\/immich-machine-learning:(v[\w.-]+)/.exec(compose)?.[1];
    expect(server, "deploy/compose.yaml : ghcr.io/immich-app/immich-server:<version>").toMatch(/^v\d+\.\d+\.\d+$/);
    expect(ml).toBe(server);
    // Base et cache : images épinglées par leur empreinte, comme dans la docker-compose.yml d'Immich.
    expect(compose).toMatch(/immich-app\/postgres:[\w.-]+@sha256:[0-9a-f]{64}/);
    expect(compose).toMatch(/valkey\/valkey:[\w.-]+@sha256:[0-9a-f]{64}/);
  });

  it("sert les empreintes des notes depuis le NAS, sans port publié, avec le modèle que SYLAS attend (lot 7)", () => {
    const compose = read("deploy/compose.yaml");
    const service = /\n {2}embeddings:\n([\s\S]*?)(?=\n {2}\S|\nvolumes:)/.exec(compose)?.[1] ?? "";
    expect(service, "deploy/compose.yaml : service « embeddings »").toMatch(/text-embeddings-inference:cpu-\d+\.\d+/);
    expect(service).toContain("profiles: [notes]");
    // Le texte des notes ne doit être joignable que par web et worker.
    expect(service).not.toMatch(/\bports:/);
    // Changer de modèle recalcule toutes les empreintes : le service et la valeur par défaut vont ensemble.
    const model = /"--model-id", "([^"]+)"/.exec(service)?.[1];
    expect(read("src/lib/env.ts")).toContain(`?? "${model}"`);
  });

  it("garde le moteur de transcription sans Internet ni port publié, avec un modèle vérifié (V7, étape 17B)", () => {
    const compose = read("deploy/compose.yaml");
    const service = (name: string) => new RegExp(`\\n {2}${name}:\\n([\\s\\S]*?)(?=\\n {2}\\S|\\n\\S)`).exec(compose)?.[1] ?? "";
    const engine = service("transcription");
    expect(engine).toContain("profiles: [vocaux]");
    expect(engine).toContain("networks: [vocaux]");
    expect(engine).toContain("read_only: true");
    expect(engine).not.toMatch(/\bports:/);
    expect(compose).toMatch(/\n {2}vocaux:\n {4}internal: true\n/);
    // Celui qui a Internet n'est pas sur le réseau des vocaux.
    expect(service("transcription-modele")).not.toContain("networks:");
    // Le worker garde son réseau habituel, sinon il perdrait la base.
    expect(service("worker")).toContain("networks: [default, vocaux]");
    const script = read("deploy/transcription/transcription.sh");
    for (const model of TRANSCRIPTION_MODELS) expect(script, model).toMatch(new RegExp(`  ${model}\\) sha1=[0-9a-f]{40} ;;`));
    expect(compose.match(/SYLAS_TRANSCRIPTION_MODEL:-([\w.-]+)/g)).toEqual(
      Array.from({ length: 4 }, () => `SYLAS_TRANSCRIPTION_MODEL:-${TRANSCRIPTION_MODELS[0]}`),
    );
    expect(read("deploy/transcription/Dockerfile")).toMatch(/ARG WHISPER_COMMIT=[0-9a-f]{40}\n/);
  });

  it("garde le traducteur sans Internet ni port publié, sur la même image Node.js que SYLAS (V7, étape 17D)", () => {
    const compose = read("deploy/compose.yaml");
    const service = (name: string) => new RegExp(`\\n {2}${name}:\\n([\\s\\S]*?)(?=\\n {2}\\S|\\n\\S)`).exec(compose)?.[1] ?? "";
    const engine = service("traduction");
    expect(engine).toContain("profiles: [traduction]");
    expect(engine).toContain("networks: [traduction]");
    expect(engine).toContain("read_only: true");
    expect(engine).toContain("traduction:/modeles:ro");
    expect(engine).not.toMatch(/\bports:/);
    expect(compose).toMatch(/\n {2}traduction:\n {4}internal: true\n/);
    // Celui qui a Internet n'est pas sur le réseau des messages ; le web garde le sien, sinon il perdrait la base.
    expect(service("traduction-modeles")).toContain("telecharger.mjs");
    expect(service("traduction-modeles")).not.toContain("networks:");
    expect(service("web")).toContain("networks: [default, traduction]");
    const image = (file: string) => /ARG NODE_IMAGE=(\S+)/.exec(read(file))?.[1];
    expect(image("deploy/traduction/Dockerfile")).toBe(image("Dockerfile"));
  });

  it("construit les images avec la version de Node.js de .nvmrc", () => {
    const major = read(".nvmrc").trim();
    const image = /ARG NODE_IMAGE=node:(\d+)/.exec(read("Dockerfile"))?.[1];
    expect(image, "Dockerfile : ARG NODE_IMAGE=node:<version>").toBe(major);
  });
});

describe("image du worker", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  // Dossiers que le worker charge (le reste de src/ est l'interface Next.js, ADR 0002).
  const nextOnly = ["src/app", "src/components", "src/server"];
  const files = (dir: string): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return nextOnly.includes(path) ? [] : files(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    });

  it("contient tout ce que le cœur importe hors de src/ et scripts/", () => {
    // Le worker exécute le TypeScript tel quel (tsx) : un dossier importé mais absent de l'image le fait tomber au démarrage.
    const imported = new Set<string>();
    for (const file of [...files("src"), ...files("scripts")]) {
      for (const match of readFileSync(join(root, file), "utf8").matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)) {
        imported.add(relative(root, resolve(root, dirname(file), match[1]!)).split("/")[0]!);
      }
    }
    const worker = read("Dockerfile")
      .split(/^FROM /m)
      .find((stage) => /\sAS worker\b/.test(stage.split("\n")[0]!))!;
    const copied = new Set(
      [...worker.matchAll(/^COPY\s+(?!--from)(?:--chown=\S+\s+)?(.+)\s+\S+$/gm)].flatMap((m) => m[1]!.trim().split(/\s+/)),
    );
    const missing = [...imported].filter((dir) => !copied.has(dir));
    expect(missing, `dossiers importés par le cœur mais absents de l'image worker (Dockerfile) : ${missing.join(", ")}`).toEqual([]);
  });
});
