import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Règles vérifiées sur chaque écran : WCAG 2.2 niveau AA (AGENTS.md). */
export const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Analyse axe de la page affichée ; échoue avec la liste des défauts (règle : éléments en cause). */
export async function expectNoA11yViolations(target: Page) {
  // Après une action, Next.js rafraîchit la page (requête en cours, titre remis en flux) : on attend la fin avant l'analyse.
  // Un rafraîchissement peut encore retirer le titre le temps de le réécrire, pendant l'analyse : si c'est le seul
  // défaut, on réanalyse (deux fois au plus) ; un titre vraiment absent échoue toujours.
  let violations: Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    await target.waitForLoadState("networkidle");
    await expect(target).toHaveTitle(/\S/);
    // Un texte qui apparaît en fondu n'a pas encore sa couleur : on mesure l'écran posé. Une animation sans fin ne bloque
    // pas, et deux secondes suffisent à toutes les autres.
    await target.evaluate(async () => {
      const finite = document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity && a.playState === "running");
      await Promise.race([Promise.allSettled(finite.map((a) => a.finished)), new Promise((done) => setTimeout(done, 2_000))]);
    });
    ({ violations } = await new AxeBuilder({ page: target }).withTags(WCAG).analyze());
    if (!(violations.length === 1 && violations[0]!.id === "document-title")) break;
    await target.waitForTimeout(500);
  }
  // Chaque défaut : règle, puis éléments en cause (sélecteur et début de leur HTML, pour les retrouver).
  expect(
    violations.map(
      (v) => `${v.id} : ${v.nodes.map((n) => `${n.target.join(" ")} ${n.html.slice(0, 120)} (${n.failureSummary ?? ""})`).join(", ")}`,
    ),
  ).toEqual([]);
}
