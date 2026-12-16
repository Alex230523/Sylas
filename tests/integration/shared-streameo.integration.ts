import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { setMemberSpaces } from "@/domains/members/members";
import { memberStreameo, profilesForSharing } from "@/domains/streameo/shared-streameo";
import { ingestPlayback, listResume, updateMediaSettings } from "@/domains/streameo/watch";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * L'espace « Streameo » des proches (lot 16) contre une vraie base : Alex
 * relie un profil à un proche, qui ne voit que ce profil, et n'oublie que
 * ses propres lectures.
 */
let db: TestDatabase;
const camille = { kind: "member", userId: "camille", spaces: [] } as const;
const owner = { kind: "owner" } as const;
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const play = (id: string, type: string, profile: { id: string; name: string }, media: Record<string, unknown>, position: number) => ({
  id,
  type,
  at: at(type === "finished" ? 5 : 30),
  profile,
  media,
  positionSeconds: position,
});
const alexProfile = { id: "p-alex", name: "Alex" };
const camilleProfile = { id: "p-camille", name: "Camille" };

beforeAll(async () => {
  db = await createTestDatabase("shared_streameo");
  for (const id of ["alex", "camille", "lea"]) {
    await db.pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, initcap($1), $1 || '@example.test', false, now(), now())`,
      [id],
    );
  }
  await setMemberSpaces(db.pool, "camille", [{ space: "streameo", level: "write" }], "owner");
  await updateMediaSettings(db.pool, { baseUrl: "https://streameo.example.test" }, "owner");
  const film = (id: string, title: string) => ({
    id,
    kind: "movie",
    title,
    durationSeconds: 6000,
    url: `https://streameo.example.test/v/${id}`,
  });
  await ingestPlayback(
    db.pool,
    {
      events: [
        play("a1", "progress", alexProfile, film("film-alex", "Film d'Alex"), 1200),
        play("c1", "progress", camilleProfile, film("film-camille", "Film de Camille"), 3000),
        play("c2", "finished", camilleProfile, film("film-fini", "Film fini"), 6000),
      ],
    },
    "connector:streameo",
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("relier un profil", () => {
  it("Alex seul relie un profil à un proche ; ni une IA, ni un proche, ni un compte qui n'est pas un proche", async () => {
    await expect(
      runAction(db.pool, camille, "streameo.profile.assign", { profileId: "p-camille", userId: "camille" }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "streameo.profile.assign", { profileId: "p-camille", userId: "camille" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, owner, "streameo.profile.assign", { profileId: "p-alex", userId: "alex" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await runAction(db.pool, owner, "streameo.profile.assign", { profileId: "p-camille", userId: "camille" });
    expect(await profilesForSharing(db.pool)).toEqual([
      { id: "p-alex", name: "Alex", memberUserId: null },
      { id: "p-camille", name: "Camille", memberUserId: "camille" },
    ]);
  });
});

describe("ce qu'un proche voit et oublie", () => {
  it("sa reprise et son historique, avec le lien vers Streameo ; jamais le profil d'Alex", async () => {
    const data = await memberStreameo(db.pool, "camille");
    expect(data.profiles).toEqual(["Camille"]);
    expect(data.resume.map((w) => [w.label, w.progress, w.url])).toEqual([
      ["Film de Camille", 50, "https://streameo.example.test/v/film-camille"],
    ]);
    expect(data.history.map((w) => w.label)).toEqual(["Film fini"]);
    expect(JSON.stringify(data)).not.toContain("Film d'Alex");
    expect(await memberStreameo(db.pool, "lea")).toMatchObject({ profiles: [], resume: [], history: [] });
  });

  it("oublie une lecture de son profil, jamais une d'Alex", async () => {
    const alexWatch = (await listResume(db.pool, { profileId: "p-alex" }))[0]!.id;
    await expect(runAction(db.pool, camille, "streameo.watch.forget_mine", { id: alexWatch })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const mine = (await memberStreameo(db.pool, "camille")).resume[0]!.id;
    await runAction(db.pool, camille, "streameo.watch.forget_mine", { id: mine });
    expect((await memberStreameo(db.pool, "camille")).resume).toEqual([]);
    expect(await listResume(db.pool, { profileId: "p-alex" })).toHaveLength(1);
  });

  it("retirer le proche délie le profil sans effacer l'historique", async () => {
    await db.pool.query(`DELETE FROM "user" WHERE id = 'camille'`);
    expect((await profilesForSharing(db.pool)).find((p) => p.id === "p-camille")?.memberUserId).toBeNull();
    expect((await db.pool.query(`SELECT 1 FROM media_finishes`)).rowCount).toBe(1);
  });
});
