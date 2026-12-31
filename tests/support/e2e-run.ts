/**
 * npm run test:e2e — tests de bout en bout sur une base jetable.
 *
 * 1. crée une base vide `sylas_e2e_…` et y applique les migrations ;
 * 2. démarre les faux services du lot 2 (Claude, Open-Meteo, application du
 *    méga hub : tests/support/e2e-fakes.ts) ;
 * 3. lance Playwright (qui construit et démarre SYLAS, voir playwright.config.ts)
 *    avec SYLAS_E2E_DATABASE_URL pointant vers cette base ;
 * 4. arrête les faux services et supprime la base, que les tests réussissent ou non.
 *
 * Avant tout cela : si minuit (heure de Bruxelles) tombe dans les 55 minutes, le lanceur attend minuit passé.
 *
 * Les arguments sont transmis à Playwright : `npm run test:e2e -- --headed`.
 */
import { spawn } from "node:child_process";
import { createScratchDatabase } from "./database";
import { startE2eFakes } from "./e2e-fakes";
import { waitBeforeMidnight } from "./midnight";

// Minuit (Bruxelles) tomberait pendant le passage : on attend qu'il soit passé (voir midnight.ts).
// `SYLAS_E2E_SANS_ATTENTE=1` lance tout de suite, pour rejouer un seul parcours à la main.
const wait = process.env.SYLAS_E2E_SANS_ATTENTE === "1" ? 0 : waitBeforeMidnight(new Date());
if (wait > 0) {
  console.log(
    `Minuit (Bruxelles) tombe pendant le passage : départ dans ${Math.ceil(wait / 60_000)} minutes. ` +
      `SYLAS_E2E_SANS_ATTENTE=1 pour ne pas attendre.`,
  );
  await new Promise((resolve) => setTimeout(resolve, wait));
}

const scratch = await createScratchDatabase("e2e");
const fakes = await startE2eFakes();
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
  await fakes.stop();
  await scratch.drop();
}
process.exit(exitCode);
