import type { Page } from "@playwright/test";

/**
 * Une action rangée derrière « Plus d'actions » dans l'en-tête d'une conversation (1er janvier 2027) : Infos,
 * Rattraper, Galerie, Filtrer, Archiver, Marquer non lu.
 */
export async function moreAction(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Plus d'actions" }).click();
  await page.getByRole("dialog", { name: "Plus d'actions" }).getByRole("button", { name, exact: true }).click();
}
