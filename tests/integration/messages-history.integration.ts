import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { migrate, migrationStatus, SHARED_LEGACY_NUMBERS } from "@/lib/db/migrations";
import { createScratchDatabase, MIGRATIONS_DIR, type ScratchDatabase } from "../support/database";

/**
 * Les trois migrations Messages appliquées en production le 18/12/2026 sous 0059, 0060 et 0061
 * (ADR 0054) : elles gardent leur nom, donc leur historique ; chaque installation, quel que soit
 * son passé, converge vers la même liste sans rien rejouer.
 */
const OFFICIAL_SAME_NUMBERS = ["0059_remarques_ecartees.sql", "0060_vo2_max.sql", "0061_chevauchements_acceptes.sql"];
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

/** Un dossier de migrations réduit : ce qu'une installation donnée connaissait. */
async function directoryWith(keep: (name: string) => boolean): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "sylas-migrations-"));
  for (const name of await readdir(MIGRATIONS_DIR)) if (keep(name)) await cp(path.join(MIGRATIONS_DIR, name), path.join(dir, name));
  cleanup.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function database(name: string, directory: string | null): Promise<{ client: pg.Client; scratch: ScratchDatabase }> {
  const scratch = await createScratchDatabase(name, directory);
  const client = new pg.Client({ connectionString: scratch.url });
  await client.connect();
  cleanup.push(async () => {
    await client.end();
    await scratch.drop();
  });
  return { client, scratch };
}

const number = (name: string) => Number(name.slice(0, name.indexOf("_")));
const history = async (client: pg.Client) =>
  (
    await client.query<{ name: string; checksum: string; applied_at: Date }>(
      "SELECT name, checksum, applied_at FROM schema_migrations ORDER BY name",
    )
  ).rows;

describe("migrations Messages de la production", () => {
  it("la production du Mac (0001–0058 + Messages) reçoit les migrations officielles, sans rien rejouer ni renommer", async () => {
    const { client } = await database("prod_mac", await directoryWith((n) => number(n) <= 58 || SHARED_LEGACY_NUMBERS.has(n)));
    const messages = (await history(client)).filter((r) => SHARED_LEGACY_NUMBERS.has(r.name));
    expect(messages).toHaveLength(3);
    const applied = await migrate(client, MIGRATIONS_DIR);
    expect(applied).toEqual(expect.arrayContaining(OFFICIAL_SAME_NUMBERS));
    expect(applied.some((n) => SHARED_LEGACY_NUMBERS.has(n))).toBe(false);
    // Nom, empreinte et date des trois migrations de la production : intacts.
    expect((await history(client)).filter((r) => SHARED_LEGACY_NUMBERS.has(r.name))).toEqual(messages);
    expect((await migrationStatus(client, MIGRATIONS_DIR)).every((s) => s.state === "applied")).toBe(true);
    expect(await migrate(client, MIGRATIONS_DIR)).toEqual([]);
  });

  it("une installation issue de GitHub (sans Messages) reçoit les trois migrations Messages sous leur nom, avant la suite", async () => {
    // Avant l'intégration du 19/12, GitHub avait les migrations numérotées sans celles de Messages, et aucune
    // migration horodatée (toutes sont venues après ; certaines, comme `fils_messages`, s'appuient sur Messages).
    const { client } = await database("github", await directoryWith((n) => /^\d{4}_/.test(n) && !SHARED_LEGACY_NUMBERS.has(n)));
    const applied = await migrate(client, MIGRATIONS_DIR);
    expect(applied.slice(0, 3)).toEqual([...SHARED_LEGACY_NUMBERS]);
    expect(applied.slice(3).every((n) => /^\d{12}_/.test(n))).toBe(true);
    expect((await migrationStatus(client, MIGRATIONS_DIR)).every((s) => s.state === "applied")).toBe(true);
    expect(await migrate(client, MIGRATIONS_DIR)).toEqual([]);
  });

  it("un historique incohérent (tables Messages présentes, migrations non notées) interrompt tout, sans rien changer", async () => {
    const { client } = await database("incoherent", MIGRATIONS_DIR);
    // Comme une base passée par un autre nom des mêmes fichiers : le SQL existe, la ligne non.
    await client.query("DELETE FROM schema_migrations WHERE name = '0059_liens_messages.sql'");
    const before = await history(client);
    await expect(migrate(client, MIGRATIONS_DIR)).rejects.toThrow();
    expect(await history(client)).toEqual(before);
    expect((await migrationStatus(client, MIGRATIONS_DIR)).find((s) => s.name === "0059_liens_messages.sql")).toEqual({
      name: "0059_liens_messages.sql",
      state: "pending",
    });
  });

  it("deux migrateurs en même temps : un seul applique, l'autre n'a plus rien à faire", async () => {
    const { scratch } = await database("concurrent", null);
    const clients = [new pg.Client({ connectionString: scratch.url }), new pg.Client({ connectionString: scratch.url })];
    await Promise.all(clients.map((c) => c.connect()));
    try {
      const [a, b] = await Promise.all(clients.map((c) => migrate(c, MIGRATIONS_DIR)));
      expect([a!.length, b!.length].sort((x, y) => x - y)[0]).toBe(0);
    } finally {
      await Promise.all(clients.map((c) => c.end()));
    }
  });
});
