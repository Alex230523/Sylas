/**
 * Avant `npm run build` et `npm run dev` : copie le « worker » de MapLibre GL
 * (carte du lot 6, ADR 0030) dans public/carte/, pour qu'il soit servi par
 * SYLAS lui-même. La politique de sécurité du contenu n'autorise que les
 * workers de la même origine (worker-src 'self') ; le fichier n'est pas dans
 * Git (public/carte/ est ignoré) : il suit toujours la version installée.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const source = path.join(path.dirname(require.resolve("maplibre-gl/package.json")), "dist", "maplibre-gl-worker.mjs");
const target = path.resolve("public", "carte", "maplibre-gl-worker.mjs");
mkdirSync(path.dirname(target), { recursive: true });
copyFileSync(source, target);
console.log(`Worker de la carte copié dans ${path.relative(process.cwd(), target)}`);
