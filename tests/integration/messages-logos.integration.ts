import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { platformLogo, platformsWithLogo } from "@/domains/messages/logos";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Logos des plateformes de messagerie (29/12/2026) : déposés par une action, jamais par un écran ;
 * l'image est reconnue à ses octets ; l'événement ne porte que le nom de la plateforme.
 */
let db: TestDatabase;
const OWNER = { kind: "owner" } as const;
// Un carré d'un pixel, pas un logo : aucune marque dans les tests.
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

beforeAll(async () => {
  db = await createTestDatabase("messages_logos");
});
afterAll(async () => {
  await db?.drop();
});

describe("logos des plateformes", () => {
  it("aucun logo au départ : les pastilles gardent leurs lettres", async () => {
    expect(await platformsWithLogo(db.pool)).toEqual([]);
    expect(await platformLogo(db.pool, "slack")).toBeNull();
  });

  it("dépose un logo, le relit, et le remplace sans doublon", async () => {
    await runAction(db.pool, OWNER, "messages.logo.set", { platform: "slack", image: PIXEL });
    const first = await platformLogo(db.pool, "slack");
    expect(first?.type).toBe("image/png");
    expect(first?.bytes.equals(Buffer.from(PIXEL, "base64"))).toBe(true);
    await runAction(db.pool, OWNER, "messages.logo.set", { platform: "slack", image: PIXEL });
    await runAction(db.pool, OWNER, "messages.logo.set", { platform: "whatsapp", image: PIXEL });
    expect(await platformsWithLogo(db.pool)).toEqual(["slack", "whatsapp"]);
  });

  it("refuse ce qui n'est pas une image, une plateforme inconnue et un nom de fichier", async () => {
    const text = Buffer.from("<svg onload=alert(1)>").toString("base64");
    await expect(runAction(db.pool, OWNER, "messages.logo.set", { platform: "signal", image: text })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(runAction(db.pool, OWNER, "messages.logo.set", { platform: "minitel", image: PIXEL })).rejects.toThrow();
    expect(await platformLogo(db.pool, "../../etc/passwd")).toBeNull();
    expect(await platformLogo(db.pool, "signal")).toBeNull();
  });

  it("refuse une image de plus de 48 Ko", async () => {
    const big = Buffer.concat([Buffer.from(PIXEL, "base64"), Buffer.alloc(49 * 1024)]).toString("base64");
    await expect(runAction(db.pool, OWNER, "messages.logo.set", { platform: "signal", image: big })).rejects.toThrow();
    expect(await platformLogo(db.pool, "signal")).toBeNull();
  });

  it("l'événement nomme la plateforme, jamais l'image", async () => {
    const events = (
      await db.pool.query<{ payload: Record<string, unknown> }>(
        "SELECT payload FROM events WHERE type = 'messages.logo_changed' ORDER BY occurred_at",
      )
    ).rows;
    expect(events.length).toBe(3);
    expect(events[0]!.payload).toEqual({ platform: "slack", removed: false });
    expect(JSON.stringify(events)).not.toContain(PIXEL.slice(0, 24));
  });

  it("un agent dépose un logo seul, mais ne le retire que sur validation d'Alex", async () => {
    const { logoRemoveAction, logoSetAction } = await import("@/actions/messages");
    expect(logoSetAction.agents).toBe("autonomous");
    expect(logoRemoveAction.agents).toBe("validation");
  });

  it("retire un logo : la plateforme reprend ses lettres", async () => {
    await runAction(db.pool, OWNER, "messages.logo.remove", { platform: "whatsapp" });
    expect(await platformsWithLogo(db.pool)).toEqual(["slack"]);
    await expect(runAction(db.pool, OWNER, "messages.logo.remove", { platform: "whatsapp" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
