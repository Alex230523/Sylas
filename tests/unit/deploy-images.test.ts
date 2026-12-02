import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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

  it("construit les images avec la version de Node.js de .nvmrc", () => {
    const major = read(".nvmrc").trim();
    const image = /ARG NODE_IMAGE=node:(\d+)/.exec(read("Dockerfile"))?.[1];
    expect(image, "Dockerfile : ARG NODE_IMAGE=node:<version>").toBe(major);
  });
});
