import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Les fenêtres de saisie (src/components/add-menu.tsx) : un formulaire ne vit
 * plus dans la page, il s'ouvre depuis le bouton « + Ajouter » ou depuis le
 * bouton d'une ligne. Ces aides ouvrent la fenêtre et la rendent.
 */

/** Ouvre le menu « + Ajouter » de la page, choisit une ligne et rend la fenêtre ouverte. */
export async function openAdd(page: Page, entry: string | RegExp): Promise<Locator> {
  await page.getByRole("button", { name: "+ Ajouter", exact: true }).click();
  await page.getByRole("menuitem", { name: entry, exact: typeof entry === "string" }).click();
  return openedWindow(page);
}

/** La fenêtre ouverte (une seule à la fois). */
export async function openedWindow(page: Page): Promise<Locator> {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Clique le bouton d'une ligne (« Modifier »…) et rend la fenêtre ouverte. */
export async function openFrom(page: Page, button: Locator): Promise<Locator> {
  await button.click();
  return openedWindow(page);
}

/** Ferme la fenêtre ouverte par son bouton « Fermer ». */
export async function closeWindow(page: Page): Promise<void> {
  await page.getByRole("dialog").getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Une page qui n'a qu'une chose à ajouter : son bouton (« + Ajouter un trophée ») ouvre directement la fenêtre. */
export async function openOnly(page: Page, label: string): Promise<Locator> {
  await page.getByRole("button", { name: `+ ${label}`, exact: true }).click();
  return openedWindow(page);
}
