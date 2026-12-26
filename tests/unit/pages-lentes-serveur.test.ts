import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "@/lib/db";
import { installRequestTimer, slowJournal, timePool } from "@/server/slow-requests";

/**
 * Le chronomètre posé sur le serveur HTTP : une vraie requête, un faux pool
 * (aucune base). Vérifie que les requêtes SQL et l'attente d'une connexion
 * sont attribuées à la bonne réponse, même quand deux réponses se chevauchent.
 */
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("chronomètre des réponses", () => {
  const fake = {
    query: async () => (await sleep(30), { rows: [] }),
    connect: async () => (await sleep(120), { query: async () => (await sleep(10), { rows: [] }), release: () => {} }),
  };
  const pool = timePool(fake as unknown as Pool);
  let server: http.Server;
  let base = "";

  beforeAll(async () => {
    installRequestTimer(http);
    server = http.createServer(async (request, response) => {
      const url = request.url ?? "/";
      if (url.startsWith("/lente")) {
        await Promise.all([pool.query("SELECT 1"), pool.query("SELECT 2"), pool.query("SELECT 3")]);
        const client = await pool.connect();
        await client.query("SELECT 4");
        client.release();
        await sleep(1000);
      } else if (url.startsWith("/rapide")) {
        await pool.query("SELECT 1");
      }
      response.statusCode = url.startsWith("/absente") ? 404 : 200;
      response.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => void server.close(() => resolve())));

  it("compte chaque réponse, garde la lente avec ses requêtes et son attente, pas la rapide ni les fichiers", async () => {
    const before = slowJournal().served;
    await Promise.all([
      fetch(`${base}/lente/3f2b8c1e-9a4d-4e21-8c55-0123456789ab?q=texte+secret`, { headers: { rsc: "1" } }),
      fetch(`${base}/rapide`),
      fetch(`${base}/_next/static/chunks/a.js`),
    ]);
    // La fin d'une réponse est notée juste après son envoi.
    await sleep(50);
    const journal = slowJournal();
    expect(journal.served - before).toBe(2);
    const slow = journal.entries[0]!;
    expect(slow).toMatchObject({ method: "GET", path: "/lente/…", kind: "navigation", status: 200, queries: 4 });
    expect(JSON.stringify(journal.entries)).not.toContain("secret");
    expect(slow.ms).toBeGreaterThanOrEqual(1100);
    // Trois requêtes de 30 ms en même temps, puis une de 10 ms : le cumul, pas la durée écoulée.
    expect(slow.dbMs).toBeGreaterThanOrEqual(90);
    expect(slow.dbMs).toBeLessThan(600);
    expect(slow.poolWaitMs).toBeGreaterThanOrEqual(110);
    expect(journal.entries.some((e) => e.path === "/rapide")).toBe(false);
  });

  it("hors d'une réponse (tâche de fond), le pool répond sans rien compter", async () => {
    const before = JSON.stringify(slowJournal());
    await pool.query("SELECT 1");
    const client = await pool.connect();
    await client.query("SELECT 2");
    expect(JSON.stringify(slowJournal())).toBe(before);
  });
});
