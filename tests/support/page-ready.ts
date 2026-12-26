import type { Page } from "@playwright/test";

/**
 * Attend que React ait pris la page en main. Un clic envoyé juste après le chargement, avant ce moment, tombe
 * dans le vide : le bouton existe, son geste pas encore (échecs au hasard vus sur la CI le 25/12/2026).
 */
export const pageReady = (page: Page) =>
  page.waitForFunction(() => {
    const side = document.querySelector("aside.side");
    return !!side && Object.keys(side).some((key) => key.startsWith("__reactFiber"));
  });
