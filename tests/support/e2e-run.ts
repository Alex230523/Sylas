/**
 * npm run test:e2e — tests de bout en bout sur une base jetable.
 *
 * 1. crée une base vide `sylas_e2e_…` et y applique les migrations ;
 * 2. lance Playwright (qui construit et démarre SYLAS, voir playwright.config.ts)
 *    avec SYLAS_E2E_DATABASE_URL pointant vers cette base ;
 * 3. supprime la base, que les tests réussissent ou non.
 *
 * Les arguments sont transmis à Playwright : `npm run test:e2e -- --headed`.
 */
import { spawn } from "node:child_process";
import { createScratchDatabase } from "./database";

const scratch = await createScratchDatabase("e2e");
let exitCode = 1;
try {
  exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)], {
      stdio: "inherit",
      env: { ...process.env, SYLAS_E2E_DATABASE_URL: scratch.url },
    });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
} finally {
  await scratch.drop();
}
process.exit(exitCode);
