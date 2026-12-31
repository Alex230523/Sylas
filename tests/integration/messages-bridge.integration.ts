import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { setModuleEnabled } from "@/lib/modules/settings";
import { bridgeInput, receiveMessages } from "@/domains/messages/bridge";
import { countMessagesToHandle } from "@/domains/messages/counts";
import { listShared } from "@/domains/messages/shared";
import {
  catchupInput,
  readCatchup,
  relayOverview,
  relayReportInput,
  relaySupportsCatchup,
  reportRelay,
  requestCatchup,
  takeCatchup,
} from "@/domains/messages/relay";
import { authenticateCaptureToken, createCaptureToken, revokeCaptureToken } from "@/domains/tasks/capture";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La relève du Mac contre une vraie base : un message n'entre qu'une fois, une
 * relève toutes les deux minutes n'empile pas les alertes, le compteur du menu
 * ne compte que ce qui attend une réponse, et un module coupé refuse la relève.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const item = (n: number) => ({
  platform: "Messenger" as const,
  sender: "Personne fictive",
  text: `Contenu fictif ${n}`,
  received: new Date(Date.UTC(2026, 0, 1, 12, n)).toISOString(),
  digest: String(n).padStart(64, "0"),
});

beforeAll(async () => {
  db = await createTestDatabase("messages_bridge");
});
afterAll(async () => {
  await db?.drop();
});

describe("Relève des messages", () => {
  it("garde chaque message une fois, chiffré, et une seule alerte non lue", async () => {
    expect(await receiveMessages(db.pool, keyring, bridgeInput.parse({ items: [item(1), item(2)] }), "owner")).toEqual({ added: 2 });
    expect(await receiveMessages(db.pool, keyring, bridgeInput.parse({ items: [item(2), item(3)] }), "owner")).toEqual({ added: 1 });
    const raw = await db.pool.query<{ content_encrypted: string }>("SELECT content_encrypted FROM shared_messages");
    expect(raw.rows).toHaveLength(3);
    expect(raw.rows.every((r) => !r.content_encrypted.includes("Contenu fictif"))).toBe(true);
    expect((await listShared(db.pool, keyring)).map((m) => m.excerpt).sort()).toEqual([
      "Contenu fictif 1",
      "Contenu fictif 2",
      "Contenu fictif 3",
    ]);
    const alerts = await db.pool.query("SELECT 1 FROM notifications WHERE source='messages' AND read_at IS NULL");
    expect(alerts.rows).toHaveLength(1);
  });

  it("ne compte au menu que les messages qui attendent une réponse", async () => {
    expect(await countMessagesToHandle(db.pool)).toBe(0);
    await db.pool.query(
      "UPDATE shared_messages SET reply_due=CURRENT_DATE WHERE id=(SELECT id FROM shared_messages ORDER BY received_at LIMIT 1)",
    );
    expect(await countMessagesToHandle(db.pool)).toBe(1);
  });

  it("refuse la relève quand le module est coupé, sans rien écrire", async () => {
    await setModuleEnabled(db.pool, "messages", false, "owner");
    await expect(receiveMessages(db.pool, keyring, bridgeInput.parse({ items: [item(4)] }), "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const receipts = await db.pool.query("SELECT 1 FROM message_receipts");
    expect(receipts.rows).toHaveLength(3);
    await setModuleEnabled(db.pool, "messages", true, "owner");
    expect(await receiveMessages(db.pool, keyring, bridgeInput.parse({ items: [item(4)] }), "owner")).toEqual({ added: 1 });
  });

  it("montre l'état de la relève sans rien de ce que contiennent les messages", async () => {
    expect((await relayOverview(db.pool)).state).toBe("never");
    const { token, record } = await createCaptureToken(db.pool, { label: "Relève du Mac", scope: "messages" }, "owner");
    const owner = (await authenticateCaptureToken(db.pool, token, "messages"))!;
    let overview = await relayOverview(db.pool);
    expect(overview.state).toBe("fresh");
    expect(overview.report).toBeNull();
    expect(overview.lastReceived.Messenger).toBeInstanceOf(Date);

    const checked = new Date().toISOString();
    const report = (state: string) => ({ status: { version: "2.0", accounts: [{ platform: "Messenger", state, checked, added: 1 }] } });
    const principal = { kind: "token", scope: "messages", tokenId: owner.id } as const;
    await runAction(db.pool, principal, "messages.relay.report", report("ok"), {});
    await runAction(db.pool, principal, "messages.relay.report", report("ok"), {});
    await runAction(db.pool, principal, "messages.relay.report", report("disconnected"), {});
    overview = await relayOverview(db.pool);
    expect(overview.report).toMatchObject({ version: "2.0", accounts: [{ platform: "Messenger", state: "disconnected" }] });
    // Un événement par changement d'état, pas un par passage.
    expect((await listEvents(db.pool, { type: "messages.relay_changed" })).length).toBe(2);

    // Rattrapage (31/12/2026) : refusé tant que la relève est trop ancienne pour le comprendre.
    expect(relaySupportsCatchup("2.3")).toBe(false);
    expect(relaySupportsCatchup("2.4")).toBe(true);
    expect(relaySupportsCatchup("3.0")).toBe(true);
    await expect(requestCatchup(db.pool, { hours: 24 }, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await readCatchup(db.pool)).toBeNull();
    await runAction(db.pool, principal, "messages.relay.report", { status: { version: "2.4", accounts: [] } }, {});
    // Un agent ne demande pas de rattrapage ; Alex, oui. La demande est remise une seule fois à la relève.
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "messages.relay.catchup", { hours: 24 }, {}),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await runAction(db.pool, { kind: "owner" }, "messages.relay.catchup", { hours: 72 }, {});
    expect(await readCatchup(db.pool)).toMatchObject({ hours: 72, deliveredAt: null });
    expect(await takeCatchup(db.pool)).toBe(72);
    expect(await takeCatchup(db.pool)).toBeNull();
    expect((await readCatchup(db.pool))!.deliveredAt).toBeInstanceOf(Date);
    expect(catchupInput.safeParse({ hours: 500 }).success).toBe(false);
    await runAction(db.pool, principal, "messages.relay.report", report("disconnected"), {});

    // Un texte libre ou un champ en plus n'entre pas : seul l'état fermé passe.
    expect(relayReportInput.safeParse(report("Compte de Jean Dupont")).success).toBe(false);
    expect(relayReportInput.safeParse({ status: { version: "2.0", accounts: [], text: "x" } }).success).toBe(false);
    // Le jeton de capture de tâches ne dépose pas de bilan.
    await expect(
      runAction(db.pool, { kind: "token", scope: "capture", tokenId: owner.id }, "messages.relay.report", report("ok"), {}),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Deux jetons actifs : le second signale l'ancien jeton à révoquer.
    const second = await createCaptureToken(db.pool, { label: "Nouveau jeton", scope: "messages" }, "owner");
    expect((await relayOverview(db.pool)).activeTokens).toHaveLength(2);
    await revokeCaptureToken(db.pool, record.id, "owner");
    overview = await relayOverview(db.pool);
    expect(overview.activeTokens.map((t) => t.hint)).toEqual([second.record.hint]);
    // Le bilan du jeton révoqué ne s'affiche plus.
    expect(overview.report).toBeNull();
    await reportRelay(db.pool, second.record.id, relayReportInput.parse(report("ok")), "owner");
    expect((await relayOverview(db.pool)).report?.accounts[0]?.state).toBe("ok");
  });
});
