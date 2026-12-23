import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { DEFAULT_APPEARANCE, getAppearance, getWallpaper } from "@/domains/appearance/appearance";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Réglages › Apparence (Communication V7, étape 03) : un seul réglage, celui d'Alex ; une image privée
 * vérifiée sur ses octets ; des largeurs de colonnes par écran et par format ; aucun agent n'y touche.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const agent = { kind: "agent", agentId: "assistant" } as const;

// Les plus petites images valides de chaque format (fictives, générées pour le test).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

beforeAll(async () => {
  db = await createTestDatabase("apparence");
});
afterAll(async () => {
  await db?.drop();
});

describe("apparence", () => {
  it("part des valeurs par défaut : Système, Aurore, 36 %, menu déplié", async () => {
    expect(await getAppearance(db.pool)).toEqual(DEFAULT_APPEARANCE);
  });

  it("garde ce qu'Alex choisit, champ par champ, et l'annonce sans contenu", async () => {
    await runAction(db.pool, owner, "appearance.update", { theme: "dark", transparency: 30 });
    await runAction(db.pool, owner, "appearance.update", { rail: "expanded" });
    const now = await getAppearance(db.pool);
    expect(now).toMatchObject({ theme: "dark", wallpaper: "aurore", transparency: 30, rail: "expanded" });
    const events = (await listEvents(db.pool, { limit: 10 })).filter((e) => e.type === "appearance.changed");
    expect(events.map((e) => e.payload)).toContainEqual({ what: "settings" });
  });

  it("refuse une transparence hors de 0 à 60 et un thème inconnu", async () => {
    // Le schéma refuse avant toute écriture (la route le traduit en INVALID_INPUT).
    await expect(runAction(db.pool, owner, "appearance.update", { transparency: 61 })).rejects.toThrow(/60/);
    await expect(runAction(db.pool, owner, "appearance.update", { theme: "neon" })).rejects.toThrow();
  });

  it("n'accepte « Mon image » qu'avec une image importée, vérifiée sur ses octets", async () => {
    await expect(runAction(db.pool, owner, "appearance.update", { wallpaper: "custom" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    // Un texte déguisé en image est refusé, quel que soit son nom.
    await expect(
      runAction(db.pool, owner, "appearance.wallpaper.set", { bytes: Buffer.from("<svg onload=alert(1)>") }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const { digest } = await runAction(db.pool, owner, "appearance.wallpaper.set", { bytes: PNG });
    expect(digest).toMatch(/^[0-9a-f]{16}$/);
    await runAction(db.pool, owner, "appearance.update", { wallpaper: "custom" });
    expect(await getAppearance(db.pool)).toMatchObject({ wallpaper: "custom", wallpaperDigest: digest });
    expect((await getWallpaper(db.pool))?.mime).toBe("image/png");
  });

  it("retirer l'image rend le fond intégré", async () => {
    await runAction(db.pool, owner, "appearance.wallpaper.remove", {});
    expect(await getWallpaper(db.pool)).toBeNull();
    expect(await getAppearance(db.pool)).toMatchObject({ wallpaper: "aurore", wallpaperDigest: null });
  });

  it("mémorise une largeur par écran et par format, et l'oublie au double-clic", async () => {
    await runAction(db.pool, owner, "appearance.panes.save", { view: "messages@large", handle: "liste", width: 420 });
    await runAction(db.pool, owner, "appearance.panes.save", { view: "messages@bureau", handle: "liste", width: 320 });
    expect((await getAppearance(db.pool)).paneSizes).toEqual({ "messages@large": { liste: 420 }, "messages@bureau": { liste: 320 } });
    await runAction(db.pool, owner, "appearance.panes.save", { view: "messages@large", handle: "liste", width: null });
    expect((await getAppearance(db.pool)).paneSizes).toEqual({ "messages@bureau": { liste: 320 } });
    await expect(runAction(db.pool, owner, "appearance.panes.save", { view: "../etc", handle: "liste", width: 300 })).rejects.toThrow(
      /view|pattern/,
    );
  });

  it("« Réinitialiser » rend les valeurs d'origine sans toucher aux largeurs", async () => {
    await runAction(db.pool, owner, "appearance.update", { reset: true });
    const now = await getAppearance(db.pool);
    expect(now).toMatchObject({ theme: "system", wallpaper: "aurore", transparency: 36, rail: "expanded" });
    expect(now.paneSizes).toEqual({ "messages@bureau": { liste: 320 } });
  });

  it("aucun agent ne change l'apparence ni n'importe une image", async () => {
    await expect(runAction(db.pool, agent, "appearance.update", { theme: "light" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, agent, "appearance.wallpaper.set", { bytes: PNG })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await getAppearance(db.pool)).theme).toBe("system");
  });
});
