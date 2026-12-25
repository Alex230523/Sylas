import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { addPersonRole } from "@/domains/crm/identities";
import { createPerson } from "@/domains/crm/people";
import { receiveThreads } from "@/domains/messages/bridge";
import { suggestProjects } from "@/domains/messages/project-suggest";
import { accountNames, listThreads, relayBatchInput, setThreadPrivate, threadsForProject } from "@/domains/messages/threads";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Étape 15B (Communication V7, MSG5), contre une vraie base et une relève fictive : projets proposés, comptes, onglet d'un projet. */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
let lou = "";
const act = (name: Parameters<typeof runAction>[2], input: unknown, actor: Parameters<typeof runAction>[1] = { kind: "owner" }) =>
  runAction(db.pool, actor, name, input as never, {}, { keyring: () => keys });
let n = 0;
const receive = (chat: string, type: "single" | "group", title: string, texts: string[], account = "compte-1") =>
  receiveThreads(
    db.pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account,
      chats: [{ id: chat, type, title }],
      items: texts.map((text) => ({
        chat,
        id: `m${++n}`,
        outgoing: false,
        sender: "Lou Fictive",
        timestamp: new Date(Date.now() - 3_600_000 + n * 1000).toISOString(),
        sortKey: String(1000 + n),
        text,
      })),
    }),
    "owner",
  );
const thread = async (title: string) =>
  (await listThreads(db.pool, keys, { includeExcluded: true })).threads.find((t) => t.title === title)!;
const suggested = async (title: string) => (await suggestProjects(db.pool, keys, (await thread(title)).id)).map((p) => [p.id, p.reasons]);

beforeAll(async () => {
  db = await createTestDatabase("messages_classement");
  await db.pool.query(
    `INSERT INTO contexts (id, label, color) VALUES ('projet-a', 'Projet Alpha', '#1d4ed8'), ('projet-b', 'Projet Bêta', '#0f766e')`,
  );
  lou = (await createPerson(db.pool, { givenName: "Lou", familyName: "Fictive", inICloud: false }, "owner")).id;
  await addPersonRole(db.pool, { personId: lou, typeId: "sponsor", contextId: "projet-a" }, "owner");
  await receive("direct", "single", "Lou directe", ["Bonjour"]);
  await receive("groupe", "group", "Groupe du midi", ["Le projet alpha avance", "Projet Alpha demain", "Rien"]);
  await db.pool.query("UPDATE message_threads SET person_id = $1", [lou]);
});
afterAll(async () => {
  await db?.drop();
});

describe("« Associer cette conversation à… »", () => {
  it("le rôle d'une personne vaut pour sa conversation, jamais pour un groupe ; un sujet demande trois messages", async () => {
    expect(await suggested("Lou directe")).toEqual([["projet-a", ["Lou Fictive : Sponsor"]]]);
    expect(await suggested("Groupe du midi")).toEqual([]);
    await receive("groupe", "group", "Groupe du midi", ["Budget du projet alpha"]);
    expect(await suggested("Groupe du midi")).toEqual([["projet-a", ["cité dans 3 messages récents"]]]);
  });

  it("rien d'une conversation privée ; valider range tout le fil ; retirer le projet vaut correction", async () => {
    const { id } = await thread("Lou directe");
    await setThreadPrivate(db.pool, { id, value: true }, "owner");
    expect(await suggested("Lou directe")).toEqual([]);
    await setThreadPrivate(db.pool, { id, value: false }, "owner");
    const answer = (accept: boolean, projectId = "projet-a") => act("messages.thread.associate", { threadId: id, projectId, accept });
    await expect(answer(true, "famille")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      act("messages.thread.associate", { threadId: id, projectId: "projet-a", accept: true }, { kind: "agent", agentId: "assistant" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await answer(true);
    const linked = await thread("Lou directe");
    expect(linked.contextId).toBe("projet-a");
    expect(await suggested("Lou directe")).toEqual([]);
    await expect(answer(true, "projet-b")).rejects.toMatchObject({ code: "CONFLICT" });

    await act("slack.waiting.links", {
      id: `thread:${id}`,
      personId: lou,
      contextId: null,
      due: null,
      showIdentity: false,
      revision: linked.revision,
    });
    expect(await suggested("Lou directe")).toEqual([]);
    // Un rôle appris depuis est un élément nouveau.
    await addPersonRole(db.pool, { personId: lou, typeId: "benevole", contextId: "projet-a" }, "owner");
    expect(await suggested("Lou directe")).toEqual([["projet-a", ["Lou Fictive : Bénévole"]]]);
    await answer(false);
    expect(await suggested("Lou directe")).toEqual([]);
  });

  it("le nom d'un groupe suffit, un refus tient", async () => {
    await receive("titre", "group", "Équipe Projet Bêta", ["Bonjour"]);
    expect(await suggested("Équipe Projet Bêta")).toEqual([["projet-b", ["le nom du groupe le cite"]]]);
    const { id } = await thread("Équipe Projet Bêta");
    await act("messages.thread.associate", { threadId: id, projectId: "projet-b", accept: false });
    expect(await suggested("Équipe Projet Bêta")).toEqual([]);
  });
});

describe("Comptes et onglet Communication d'un projet", () => {
  it("numérote les comptes seulement quand une plateforme en a plusieurs", async () => {
    expect((await accountNames(db.pool)).size).toBe(0);
    await receive("ailleurs", "single", "Autre compte", ["Bonjour"], "compte-2");
    expect([...(await accountNames(db.pool)).values()]).toEqual(["WhatsApp, compte 1", "WhatsApp, compte 2"]);
  });

  it("montre discussions et groupes du projet, principal ou secondaire, sans exclus ni archivés", async () => {
    const [direct, group, other] = [await thread("Lou directe"), await thread("Groupe du midi"), await thread("Autre compte")];
    await db.pool.query("UPDATE message_threads SET context_id = 'projet-b' WHERE id = ANY($1)", [[direct.id, other.id]]);
    await db.pool.query("UPDATE message_threads SET context_id = 'projet-a' WHERE id = $1", [group.id]);
    await act("messages.thread.projects", { threadId: group.id, projectIds: ["projet-b"] });
    await db.pool.query("UPDATE message_threads SET archived_at = now() WHERE id = $1", [other.id]);
    const view = await threadsForProject(db.pool, keys, "projet-b");
    expect(view.direct.map((t) => [t.title, t.unread])).toEqual([["Lou Fictive", 1]]);
    expect(view.groups.map((t) => t.id)).toEqual([group.id]);
    expect([view.directTotal, view.groupsTotal]).toEqual([1, 1]);
    expect((await threadsForProject(db.pool, keys, "projet-a")).directTotal).toBe(0);
    await db.pool.query("UPDATE message_threads SET excluded_at = now() WHERE id = $1", [direct.id]);
    expect((await threadsForProject(db.pool, keys, "projet-b")).directTotal).toBe(0);
  });
});
