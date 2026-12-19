import pg from "pg";
import { expect, it } from "vitest";
import { migrate, migrationStatus } from "@/lib/db/migrations";
import { createScratchDatabase, MIGRATIONS_DIR } from "../support/database";

it("reconnaît les migrations Messages déjà appliquées sur Mac et préserve leurs dates", async () => {
  const scratch = await createScratchDatabase("history");
  const client = new pg.Client({ connectionString: scratch.url });
  try {
    await client.connect();
    const pairs = [
      ["0059_liens_messages.sql", "0061_liens_messages.sql"],
      ["0060_messages_partages.sql", "0062_messages_partages.sql"],
      ["0061_passerelle_messages.sql", "0063_passerelle_messages.sql"],
    ] as const;
    const history = async () => (await client.query("SELECT * FROM schema_migrations ORDER BY name")).rows;
    const before = await history();
    for (const [oldName, newName] of pairs) {
      const result = await client.query("UPDATE schema_migrations SET name = $1 WHERE name = $2", [oldName, newName]);
      expect(result.rowCount).toBe(1);
    }
    const local = await history();
    expect((await migrationStatus(client, MIGRATIONS_DIR)).every((entry) => entry.state === "applied")).toBe(true);
    expect(await history()).toEqual(local);
    expect(await migrate(client, MIGRATIONS_DIR)).toEqual([]);
    expect(await history()).toEqual(before);
    expect(await migrate(client, MIGRATIONS_DIR)).toEqual([]);
  } finally {
    await client.end();
    await scratch.drop();
  }
});
