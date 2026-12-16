import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import {
  claimInvitation,
  completeInvitation,
  listInvitations,
  listMembers,
  memberSpaces,
  openInvitation,
  releaseInvitation,
} from "@/domains/members/members";
import { listAudit } from "@/lib/audit/audit";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Les proches (lot 16, ADR 0046) contre une vraie base : invitation à usage
 * unique, cinq proches au plus, espaces, retrait. Les rôles sont fixés par la
 * base (trigger user_role_guard), jamais par la demande.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;

beforeAll(async () => {
  db = await createTestDatabase("members");
  await addUser("alex", "alex@example.test");
});
afterAll(async () => {
  await db?.drop();
});

/** Un compte créé comme le ferait Better Auth (sans rôle : la base le fixe). */
async function addUser(id: string, email: string): Promise<string> {
  await db.pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $1, $2, false, now(), now())`,
    [id, email],
  );
  return id;
}

describe("invitations", () => {
  it("un lien ne sert qu'une fois, ouvre les espaces choisis et s'inscrit au nom du proche", async () => {
    const { invitation, token } = await runAction(db.pool, owner, "members.invite", {
      name: "Camille",
      spaces: [
        { space: "maison", level: "write" },
        { space: "calendrier", level: "read" },
      ],
    });
    expect(token).toMatch(/^sylas_inv_/);
    expect(await openInvitation(db.pool, token)).toMatchObject({ name: "Camille", status: "pending" });
    const raw = await db.pool.query(`SELECT * FROM member_invitations WHERE id = $1`, [invitation.id]);
    expect(JSON.stringify(raw.rows)).not.toContain(token);

    const claimed = await claimInvitation(db.pool, token);
    await expect(claimInvitation(db.pool, token)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await openInvitation(db.pool, token)).toBeNull();
    // La création du compte a échoué : le lien redevient utilisable.
    await releaseInvitation(db.pool, claimed.id);
    const again = await claimInvitation(db.pool, token);
    const userId = await addUser("camille", "camille@example.test");
    await completeInvitation(db.pool, again.id, userId);

    expect(await memberSpaces(db.pool, userId)).toEqual([
      { space: "calendrier", level: "read" },
      { space: "maison", level: "write" },
    ]);
    const members = await listMembers(db.pool);
    expect(members.map((m) => [m.name, m.securityComplete])).toEqual([["camille", false]]);
    const joined = await db.pool.query<{ actor: string }>(`SELECT actor FROM events WHERE type = 'member.joined'`);
    expect(joined.rows).toEqual([{ actor: "member:camille" }]);
    expect(JSON.stringify((await db.pool.query(`SELECT payload FROM events WHERE type LIKE 'member.%'`)).rows)).not.toContain("Camille");
  });

  it("refuse un calendrier en écriture, et un lien annulé ou expiré", async () => {
    await expect(
      runAction(db.pool, owner, "members.invite", { name: "Sam", spaces: [{ space: "calendrier", level: "write" }] }),
    ).rejects.toMatchObject({ name: "ZodError" });
    const { invitation, token } = await runAction(db.pool, owner, "members.invite", { name: "Sam", spaces: [] });
    await runAction(db.pool, owner, "members.invitation.revoke", { id: invitation.id });
    expect(await openInvitation(db.pool, token)).toBeNull();
    await expect(claimInvitation(db.pool, token)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await openInvitation(db.pool, token, new Date(Date.now() + 8 * 24 * 3600 * 1000))).toBeNull();
    expect(await openInvitation(db.pool, "nimporte-quoi")).toBeNull();
  });

  it("cinq proches au plus, invitations en cours comprises — et la base le garantit aussi", async () => {
    // Camille est déjà là : quatre invitations de plus remplissent les places.
    for (const name of ["Ana", "Ben", "Chloé", "Dan"]) await runAction(db.pool, owner, "members.invite", { name, spaces: [] });
    expect((await listInvitations(db.pool)).length).toBe(4);
    await expect(runAction(db.pool, owner, "members.invite", { name: "Eve", spaces: [] })).rejects.toMatchObject({ code: "CONFLICT" });
    for (const [i, id] of ["p2", "p3", "p4", "p5"].entries()) await addUser(id, `p${i}@example.test`);
    await expect(addUser("p6", "p6@example.test")).rejects.toThrow(/cinq proches/);
  });
});

describe("espaces et retrait", () => {
  it("Alex choisit les espaces, puis retire l'accès : le compte et ses espaces disparaissent, l'audit reste", async () => {
    await runAction(db.pool, owner, "members.spaces.set", { userId: "camille", spaces: [{ space: "livres", level: "read" }] });
    expect(await memberSpaces(db.pool, "camille")).toEqual([{ space: "livres", level: "read" }]);
    await expect(runAction(db.pool, owner, "members.spaces.set", { userId: "alex", spaces: [] })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await runAction(db.pool, owner, "members.remove", { userId: "camille" });
    expect(await memberSpaces(db.pool, "camille")).toEqual([]);
    expect((await db.pool.query(`SELECT 1 FROM "user" WHERE id = 'camille'`)).rowCount).toBe(0);
    await expect(runAction(db.pool, owner, "members.remove", { userId: "alex" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const audit = (await listAudit(db.pool, { limit: 50 })).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(["members.invited", "auth.member_created", "members.spaces_updated", "members.removed"]));
  });

  it("ni une IA ni un proche ne décident de qui entre", async () => {
    const agent = { kind: "agent", agentId: "assistant" } as const;
    const member = { kind: "member", userId: "p2", spaces: [] } as const;
    for (const principal of [agent, member]) {
      await expect(runAction(db.pool, principal, "members.invite", { name: "Intrus", spaces: [] })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
  });
});
