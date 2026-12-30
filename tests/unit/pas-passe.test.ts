import { describe, expect, it } from "vitest";
import { missedFrom } from "@/connectors/missed";
import type { ConnectorRow } from "@/connectors/store";
import type { RelayOverview } from "@/domains/messages/relay";

/** « Ce qui n'est pas passé » : la liste et le geste de chaque famille. Données fictives. */
const now = new Date("2026-12-29T12:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
const connector = (id: string, patch: Partial<ConnectorRow>): ConnectorRow => ({
  id,
  kind: "demo",
  label: id,
  context_id: null,
  enabled: true,
  config: {},
  sync_interval_minutes: 15,
  cursor: null,
  status: "ok",
  last_sync_at: null,
  last_success_at: ago(72),
  last_error: null,
  consecutive_failures: 0,
  consent_expires_at: null,
  sync_requested_at: null,
  has_secrets: false,
  ...patch,
});
const relay = (patch: Partial<RelayOverview>): RelayOverview => ({
  state: "fresh",
  lastSeen: ago(0),
  activeTokens: [],
  report: null,
  lastReceived: {},
  ...patch,
});

describe("ce qui n'est pas passé", () => {
  it("rien quand tout va bien, ni pour un connecteur coupé", () => {
    const connectors = [connector("ok", {}), connector("coupe", { enabled: false, status: "error" })];
    expect(missedFrom({ connectors, relay: relay({}), lastReceipt: ago(2) }, now)).toEqual([]);
  });

  it("un connecteur en échec se relance ; à réautoriser, non ; le plus grave d'abord", () => {
    const items = missedFrom(
      {
        connectors: [
          connector("banque", { status: "error", last_error: "Le service n'a pas répondu.", consecutive_failures: 1 }),
          connector("mails", { status: "needs_auth" }),
          connector("agenda", { status: "error", consecutive_failures: 3, sync_requested_at: ago(0) }),
        ],
        relay: null,
        lastReceipt: null,
      },
      now,
    );
    expect(items.map((i) => [i.connectorId, i.action, i.tone, i.pending ?? false])).toEqual([
      ["mails", "reauth", "critical", false],
      ["agenda", "sync", "critical", true],
      ["banque", "sync", "warning", false],
    ]);
    expect(items[2]!.detail).toBe("Le service n'a pas répondu.");
  });

  it("la relève du Mac : en retard, arrêtée, ou un compte déconnecté — un geste sur le Mac", () => {
    const of = (r: RelayOverview) => missedFrom({ connectors: [], relay: r, lastReceipt: null }, now)[0];
    expect(of(relay({ state: "late" }))).toMatchObject({ action: "mac", tone: "warning" });
    expect(of(relay({ state: "stopped" }))).toMatchObject({ action: "mac", tone: "critical" });
    expect(of(relay({ state: "never" }))).toBeUndefined();
    const report = (state: "ok" | "disconnected" | "catching_up") => ({
      reported_at: now,
      version: "2.3",
      accounts: [{ platform: "WhatsApp" as const, state, checked: now.toISOString(), added: 0 }],
    });
    expect(of(relay({ report: report("disconnected") }))).toMatchObject({ action: "mac", detail: expect.stringContaining("1 compte") });
    expect(of(relay({ report: report("catching_up") }))).toBeUndefined();
  });

  it("Apple Santé : rien depuis plus de 36 heures — un geste sur l'iPhone ; jamais branché, rien", () => {
    const of = (last: Date | null) => missedFrom({ connectors: [], relay: null, lastReceipt: last }, now);
    expect(of(ago(35))).toEqual([]);
    expect(of(ago(37))[0]).toMatchObject({ id: "apple-sante", action: "iphone" });
    expect(of(null)).toEqual([]);
  });
});
