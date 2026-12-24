import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { authenticateCaptureToken, createCaptureToken } from "@/domains/tasks/capture";
import { listDeposits, noteDepositFailure, previewDeposit, watchStatus } from "@/domains/travel/pin-traveler-deposits";
import { listImportBatches } from "@/domains/travel/pin-traveler-import";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Dossier surveillé des voyages (atlas, lot 6) contre une vraie base : un
 * dépôt n'écrit aucun lieu, il attend Alex ; son texte n'est gardé que
 * jusqu'à sa décision ; le jeton « Voyages » ne sait rien faire d'autre.
 * Lieux fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const mac = { kind: "token", scope: "voyages", tokenId: "00000000-0000-4000-8000-000000000001" } as const;

const HEADER =
  "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description";
const pins = (rows: [string, string, number, number][]) => ({
  name: "userPins.csv",
  text: [
    HEADER,
    "",
    ...rows.map(([n, iso, lat, lng]) => `"${n}","${iso}","Pays fictif","","","","","${lat}","${lng}","false","1000.5","1","0","0",""`),
    "",
  ].join("\n"),
});
const FIRST = pins([
  ["Port Fictif", "PT", 38.7, -9.1],
  ["Cap Inventé", "PT", 37.1, -8.6],
]);
const places = async () => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM places`)).rows[0]!.n;
const stored = async (id: string) =>
  (await db.pool.query<{ files: { name: string; text?: string }[] }>(`SELECT files FROM travel_import_deposits WHERE id = $1`, [id]))
    .rows[0]!.files;
const deposit = (files: { name: string; text: string }[]) => runAction(db.pool, mac, "travel.import.deposit", { files });

beforeAll(async () => {
  db = await createTestDatabase("atlas_depots");
});
afterAll(async () => {
  await db.drop();
});

describe("dossier surveillé des voyages", () => {
  let first = "";

  it("un dépôt attend Alex : aucun lieu écrit, un événement sans contenu", async () => {
    const receipt = await deposit([FIRST]);
    first = receipt.id;
    expect(receipt).toMatchObject({ status: "pending", duplicate: false });
    expect(await places()).toBe(0);
    const [d] = await listDeposits(db.pool);
    expect(d).toMatchObject({ status: "pending", files: ["userPins.csv"], counts: { created: 2 } });
    const status = await watchStatus(db.pool);
    expect(status).toMatchObject({ paused: false, pending: 1, lastAttemptOk: true, lastError: null });
    const event = (await listEvents(db.pool, { limit: 100 })).find((e) => e.type === "travel.import_deposited")!;
    expect(event.payload).toEqual({ files: 1, pending: true });
    expect(JSON.stringify(event)).not.toContain("Port Fictif");
  });

  it("le même dépôt envoyé deux fois ne fait qu'une ligne", async () => {
    const again = await deposit([FIRST]);
    expect(again).toMatchObject({ id: first, duplicate: true });
    expect(await listDeposits(db.pool)).toHaveLength(1);
  });

  it("l'aperçu d'un dépôt est celui d'un import manuel, et n'écrit rien", async () => {
    const preview = await previewDeposit(db.pool, first);
    expect(preview.counts.created).toBe(2);
    expect(await places()).toBe(0);
  });

  it("le jeton « Voyages » ne valide pas, n'écarte pas, n'importe pas", async () => {
    await expect(runAction(db.pool, mac, "travel.deposit.apply", { id: first })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, mac, "travel.deposit.dismiss", { id: first })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, mac, "travel.import.apply", { files: [FIRST] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, mac, "travel.watch.pause", { paused: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Et un jeton d'une autre portée ne dépose pas.
    await expect(
      runAction(db.pool, { kind: "token", scope: "homestead", tokenId: mac.tokenId }, "travel.import.deposit", { files: [FIRST] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await places()).toBe(0);
  });

  it("Alex valide : le dépôt devient un lot « dossier surveillé », son texte n'est plus gardé", async () => {
    const report = await runAction(db.pool, owner, "travel.deposit.apply", { id: first, options: { confirmUndated: true } });
    expect(report.counts.created).toBe(2);
    expect(await places()).toBe(2);
    const [batch] = await listImportBatches(db.pool);
    expect(batch).toMatchObject({ id: report.batchId, mode: "watched_folder" });
    expect(await stored(first)).toEqual([{ name: "userPins.csv" }]);
    expect((await listDeposits(db.pool))[0]).toMatchObject({ status: "applied" });
    await expect(runAction(db.pool, owner, "travel.deposit.apply", { id: first })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(previewDeposit(db.pool, first)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("le lot d'un dépôt s'annule comme un autre", async () => {
    const [batch] = await listImportBatches(db.pool);
    await runAction(db.pool, owner, "travel.import.undo", { id: batch!.id });
    expect((await db.pool.query(`SELECT 1 FROM places p JOIN items i ON i.id = p.item_id WHERE i.archived_at IS NULL`)).rowCount).toBe(0);
  });

  it("des fichiers sans rien de nouveau : noté, rien à décider, texte non gardé", async () => {
    await runAction(db.pool, owner, "travel.import.apply", { files: [FIRST], options: { confirmUndated: true } });
    // Les mêmes lieux, dans un fichier qui diffère d'une ligne vide : autre empreinte, rien de nouveau.
    const receipt = await deposit([{ name: "userPins 2.csv", text: `${FIRST.text}\n` }]);
    expect(receipt).toMatchObject({ status: "empty", duplicate: false });
    expect(await stored(receipt.id)).toEqual([{ name: "userPins 2.csv" }]);
    expect((await watchStatus(db.pool)).pending).toBe(0);
  });

  it("Alex écarte un dépôt : rien n'est écrit, le texte part, c'est dans le journal d'audit", async () => {
    const before = await places();
    const receipt = await deposit([pins([["Baie Imaginaire", "GR", 37.9, 23.7]])]);
    await runAction(db.pool, owner, "travel.deposit.dismiss", { id: receipt.id });
    expect(await places()).toBe(before);
    expect(await stored(receipt.id)).toEqual([{ name: "userPins.csv" }]);
    expect((await db.pool.query(`SELECT 1 FROM audit_log WHERE action = 'travel.deposit_dismissed'`)).rowCount).toBe(1);
    // Redéposé à l'identique : SYLAS se souvient qu'il a été écarté et ne le représente pas.
    expect(await deposit([pins([["Baie Imaginaire", "GR", 37.9, 23.7]])])).toMatchObject({ status: "dismissed", duplicate: true });
  });

  it("un fichier qui n'est pas un export est refusé, et rien n'est gardé", async () => {
    const n = (await listDeposits(db.pool)).length;
    await expect(deposit([{ name: "courses.csv", text: "pain,lait\n1,2\n" }])).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(await listDeposits(db.pool)).toHaveLength(n);
  });

  it("suspendu : les dépôts sont refusés ; repris : ils passent", async () => {
    await runAction(db.pool, owner, "travel.watch.pause", { paused: true });
    const file = pins([["Île Rêvée", "IT", 40.5, 14.2]]);
    await expect(deposit([file])).rejects.toMatchObject({ code: "CONFLICT" });
    await noteDepositFailure(db.pool, "le dossier surveillé est suspendu dans SYLAS");
    expect(await watchStatus(db.pool)).toMatchObject({
      paused: true,
      lastAttemptOk: false,
      lastError: "le dossier surveillé est suspendu dans SYLAS",
    });
    await runAction(db.pool, owner, "travel.watch.pause", { paused: false });
    expect(await deposit([file])).toMatchObject({ status: "pending" });
    expect(await watchStatus(db.pool)).toMatchObject({ paused: false, lastAttemptOk: true, lastError: null, pending: 1 });
  });

  it("un jeton de portée « Voyages » se crée et ne s'authentifie que pour sa portée", async () => {
    const { token } = await createCaptureToken(db.pool, { label: "Mac · dossier Pin Traveler", scope: "voyages" }, "owner");
    expect(await authenticateCaptureToken(db.pool, token, "voyages")).not.toBeNull();
    expect(await authenticateCaptureToken(db.pool, token, "capture")).toBeNull();
    expect(await authenticateCaptureToken(db.pool, token, "homestead")).toBeNull();
  });
});
