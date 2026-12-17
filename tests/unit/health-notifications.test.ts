import { describe, expect, it } from "vitest";
import { checkDisk, formatBytes } from "@/lib/system/health";
import { notificationInputSchema, type Notification } from "@/lib/notifications/notifications";
import { pushPayloadFor, pushSubscriptionSchema } from "@/lib/notifications/push";
import { isRecentAuth } from "@/lib/auth/owner";
import { signInMethod } from "@/lib/auth/config";

/** Sondes de santé, contenu des notifications et règles de connexion. */
const thresholds = { diskWarningPercent: 15, diskCriticalPercent: 5 };
const disk = (freeBlocks: number) => async () => ({ bavail: freeBlocks, blocks: 1000, bsize: 4096 });

describe("sonde disque", () => {
  it("passe en alerte puis en critique selon l'espace libre", async () => {
    expect((await checkDisk("/data", thresholds, disk(500))).status).toBe("ok");
    expect((await checkDisk("/data", thresholds, disk(150))).status).toBe("warning");
    expect((await checkDisk("/data", thresholds, disk(40))).status).toBe("critical");
    const result = await checkDisk("/data", thresholds, disk(500));
    expect(result.message).toBe("50 % libre (2,0 Mo sur 3,9 Mo)");
  });

  it("signale un dossier illisible comme inconnu, sans planter", async () => {
    const result = await checkDisk("/absent", thresholds, async () => {
      throw new Error("ENOENT");
    });
    expect(result).toMatchObject({ status: "unknown", name: "disk" });
  });

  it("formate les tailles en unités françaises", () => {
    expect(formatBytes(512)).toBe("512 o");
    expect(formatBytes(1536)).toBe("1,5 Ko");
    expect(formatBytes(20 * 1024 ** 3)).toBe("20 Go");
  });
});

describe("notifications", () => {
  it("n'accepte que des liens internes", () => {
    const base = { level: "info", title: "T", source: "system" } as const;
    expect(notificationInputSchema.safeParse({ ...base, href: "/reglages" }).success).toBe(true);
    expect(notificationInputSchema.safeParse({ ...base, href: "https://exemple.test" }).success).toBe(false);
    expect(notificationInputSchema.safeParse({ ...base, href: "//exemple.test" }).success).toBe(false);
  });

  it("pousse le strict minimum : titre, début du texte, lien", () => {
    const notification: Notification = {
      id: "6f1d2c3b-0000-4000-8000-000000000001",
      created_at: new Date(),
      level: "critical",
      title: "Sauvegarde : échec",
      body: "x".repeat(500),
      href: null,
      item_id: null,
      source: "system",
      read_at: null,
      pushed_at: null,
      push: false,
    };
    const payload = pushPayloadFor(notification);
    expect(payload.title).toBe("⚠ Sauvegarde : échec");
    expect(payload.body).toHaveLength(140);
    expect(payload.href).toBe("/");
    expect(payload.tag).toBe(notification.id);
  });

  it("n'accepte que des abonnements push en https", () => {
    const keys = { p256dh: "BNc", auth: "tBH" };
    expect(pushSubscriptionSchema.safeParse({ endpoint: "https://web.push.apple.com/abc", keys }).success).toBe(true);
    expect(pushSubscriptionSchema.safeParse({ endpoint: "http://web.push.apple.com/abc", keys }).success).toBe(false);
  });
});

describe("connexion", () => {
  it("considère une connexion comme récente pendant 30 minutes (décision d'Alex, 17/12)", () => {
    const now = new Date("2026-10-31T12:00:00Z");
    expect(isRecentAuth(new Date("2026-10-31T11:31:00Z"), now)).toBe(true);
    expect(isRecentAuth(new Date("2026-10-31T11:29:59Z"), now)).toBe(false);
  });

  it("décrit la méthode de connexion pour le journal d'audit", () => {
    expect(signInMethod("/passkey/verify-authentication")).toBe("passkey");
    expect(signInMethod("/two-factor/verify-totp")).toBe("mot de passe + second facteur");
    expect(signInMethod("/sign-in/email")).toBe("mot de passe");
    expect(signInMethod(undefined)).toBe("inconnue");
  });
});
