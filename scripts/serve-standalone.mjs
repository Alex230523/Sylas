/**
 * npm start — démarre SYLAS construit (npm run build) avec le serveur
 * autonome de Next.js, exactement comme l'image Docker du NAS.
 *
 * `output: "standalone"` (next.config.ts) produit <build>/standalone/server.js
 * sans les fichiers statiques : on les recopie à côté, comme le fait le
 * Dockerfile, puis on lance ce serveur. Port et adresse : variables PORT et
 * HOSTNAME (par défaut 3000 et localhost).
 */
import { cpSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const distDir = process.env.SYLAS_BUILD_DIR ?? ".next";
const root = path.resolve(distDir, "standalone");
if (!existsSync(path.join(root, "server.js"))) {
  console.error(`Aucun serveur autonome dans ${root} : lancer d'abord npm run build.`);
  process.exit(1);
}
cpSync(path.resolve(distDir, "static"), path.join(root, distDir, "static"), { recursive: true });
cpSync(path.resolve("public"), path.join(root, "public"), { recursive: true });

process.env.PORT ??= "3000";
process.env.HOSTNAME ??= "localhost";
await import(pathToFileURL(path.join(root, "server.js")).href);
