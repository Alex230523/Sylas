import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { filmsFinishedBetween, listHistory, listProfiles, listResume } from "@/domains/streameo/watch";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Historique Netflix (lot 20) : les titres vus rejoignent l'historique de
 * Streameo (donc le Hall of Fame), une seule fois, sans rien mettre dans la
 * reprise ; l'événement ne porte que des comptes.
 */
let db: TestDatabase;

const CSV = [
  "Profile Name,Start Time,Duration,Attributes,Title,Supplemental Video Type,Device Type,Bookmark,Latest Bookmark,Country",
  "Alex,2026-11-02 20:14:07,01:52:10,,Film d'essai,,Apple TV,01:52:10,01:52:10,BE (Belgium)",
  "Alex,2026-11-04 21:05:00,00:44:00,,Série Témoin : Saison 1 : Le début,,iPhone,00:44:00,00:44:00,BE (Belgium)",
  "Alex,2026-11-04 22:00:00,00:03:00,,Série Témoin : Saison 1 : La suite,,iPhone,00:03:00,00:03:00,BE (Belgium)",
].join("\n");

beforeAll(async () => {
  db = await createTestDatabase("netflix");
});

afterAll(async () => {
  await db?.drop();
});

describe("Netflix", () => {
  it("range les titres vus dans l'historique, et le Hall of Fame les compte", async () => {
    expect(await runAction(db.pool, { kind: "owner" }, "streameo.netflix.import", { csv: CSV })).toEqual({
      sessions: 3,
      films: 1,
      episodes: 1,
      alreadyKnown: 0,
      notFinished: 1,
      ignored: 0,
    });
    expect((await listProfiles(db.pool)).map((p) => p.name)).toEqual(["Netflix · Alex"]);
    const history = await listHistory(db.pool, {});
    expect(history.map((h) => [h.kind, h.title, h.seriesTitle])).toEqual(
      expect.arrayContaining([
        ["movie", "Film d'essai", null],
        ["episode", "Le début", "Série Témoin"],
      ]),
    );
    expect(await filmsFinishedBetween(db.pool, "2026-11-01", "2026-11-30")).toBe(1);
    // La reprise reste celle de Streameo : rien « en cours » venu de Netflix.
    expect(await listResume(db.pool)).toEqual([]);
    const event = (await listEvents(db.pool, { limit: 5 })).find((e) => e.type === "media.history_imported")!;
    expect(event.payload).toEqual({ source: "netflix", films: 1, episodes: 1 });
  });

  it("ne compte rien deux fois quand le même export revient", async () => {
    const again = await runAction(db.pool, { kind: "owner" }, "streameo.netflix.import", { csv: CSV });
    expect(again).toMatchObject({ films: 0, episodes: 0, alreadyKnown: 2 });
    expect(await filmsFinishedBetween(db.pool, "2026-11-01", "2026-11-30")).toBe(1);
  });
});
