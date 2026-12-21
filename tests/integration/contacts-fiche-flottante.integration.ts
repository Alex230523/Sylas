import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { linkItems } from "@/lib/items/links";
import { createPerson } from "@/domains/crm/people";
import { addIdentity, addPersonRole } from "@/domains/crm/identities";
import { addInteractionNote } from "@/domains/crm/interactions";
import { personCard } from "@/domains/crm/person-card";
import { createTask } from "@/domains/tasks/tasks";
import { receiveThreads } from "@/domains/messages/bridge";
import { listThreads, relayBatchInput, threadsForPerson } from "@/domains/messages/threads";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La fiche flottante (Communication V7, étape 04B, M8) et la bande des conversations (C5), contre une vraie base
 * et des personnes fictives : un même identifiant ouvre la même personne, qu'on parte d'une adresse (Mails),
 * d'un numéro, d'une identité de plateforme (Messages) ou de l'identifiant de la fiche (Contacts).
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const ids: Record<string, string> = {};

beforeAll(async () => {
  db = await createTestDatabase("contacts_fiche_flottante");
  ids.camille = (
    await createPerson(
      db.pool,
      {
        inICloud: false,
        givenName: "Camille",
        familyName: "Fictive",
        organization: "Club Fictif ASBL",
        jobTitle: "Coordinatrice",
        emails: [{ label: "perso", value: "camille@example.test" }],
        phones: [{ label: "mobile", value: "+32 470 99 88 77" }],
        notes: "Note privée qui ne doit jamais sortir de la fiche.",
      },
      "owner",
    )
  ).id;
  ids.dupA = (
    await createPerson(
      db.pool,
      { inICloud: false, givenName: "Homonyme", familyName: "Un", emails: [{ label: null, value: "partage@example.test" }] },
      "owner",
    )
  ).id;
  ids.dupB = (
    await createPerson(
      db.pool,
      { inICloud: false, givenName: "Homonyme", familyName: "Deux", emails: [{ label: null, value: "partage@example.test" }] },
      "owner",
    )
  ).id;
  await addPersonRole(db.pool, { personId: ids.camille!, typeId: "partenaire", contextId: "tigerstorm" }, "owner");
  await addIdentity(db.pool, { personId: ids.camille!, platform: "whatsapp", value: "camille-fictive" }, "owner");
  await addInteractionNote(
    db.pool,
    ids.camille!,
    { kind: "call", occurredAt: new Date("2026-01-03T10:00:00Z").toISOString(), note: "Appel fictif" },
    "owner",
  );
  const task = await createTask(db.pool, { title: "Relancer Camille (fictif)" }, "owner");
  await linkItems(db.pool, { fromItemId: task.id, toItemId: ids.camille! }, "owner");
});
afterAll(async () => {
  await db?.drop();
});

describe("Fiche flottante", () => {
  it("un même identifiant ouvre la même personne depuis Mails, Messages et Contacts", async () => {
    const byEmail = await personCard(db.pool, { email: "CAMILLE@example.test" });
    const byPhone = await personCard(db.pool, { phone: "0470 99 88 77" });
    const byIdentity = await personCard(db.pool, { platform: "whatsapp", value: "camille-fictive" });
    const byId = await personCard(db.pool, { personId: ids.camille! });
    for (const r of [byEmail, byPhone, byIdentity, byId]) {
      expect(r.status).toBe("found");
      if (r.status === "found") expect(r.card.id).toBe(ids.camille);
    }
  });

  it("montre l'essentiel et rien de privé", async () => {
    const r = await personCard(db.pool, { personId: ids.camille! });
    if (r.status !== "found") throw new Error("fiche attendue");
    expect(r.card).toMatchObject({ displayName: "Camille Fictive", jobTitle: "Coordinatrice", organization: "Club Fictif ASBL" });
    expect(r.card.emails.map((e) => e.value)).toEqual(["camille@example.test"]);
    expect(r.card.platforms).toEqual([{ platform: "whatsapp", value: "camille-fictive" }]);
    expect(r.card.relations.map((x) => x.contextId)).toEqual(["tigerstorm"]);
    expect(r.card.exchanges.map((x) => x.kind)).toEqual(["call"]);
    expect(r.card.tasks.map((t) => t.title)).toEqual(["Relancer Camille (fictif)"]);
    expect(JSON.stringify(r.card)).not.toContain("Note privée");
  });

  it("une coordonnée partagée par deux fiches demande laquelle ; une inconnue ne relie personne", async () => {
    const shared = await personCard(db.pool, { email: "partage@example.test" });
    expect(shared.status).toBe("ambiguous");
    if (shared.status === "ambiguous") expect(shared.candidates.map((c) => c.personId).sort()).toEqual([ids.dupA, ids.dupB].sort());
    expect(await personCard(db.pool, { email: "inconnu@example.test" })).toEqual({ status: "unknown" });
  });

  it("refuse une demande sans coordonnée : un nom seul ne suffit jamais", async () => {
    await expect(personCard(db.pool, {})).rejects.toThrow();
  });
});

describe("Bande des conversations (C5)", () => {
  it("les directs d'abord, puis les groupes ; un fil exclu disparaît", async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 9, minute)).toISOString();
    const chats = [
      { id: "fil-direct", type: "single" as const, title: "Camille Fictive" },
      { id: "fil-groupe", type: "group" as const, title: "Groupe fictif" },
      { id: "fil-exclu", type: "group" as const, title: "Fil exclu" },
    ];
    const items = [
      { chat: "fil-direct", id: "d1", minute: 1 },
      { chat: "fil-groupe", id: "g1", minute: 9 },
      { chat: "fil-exclu", id: "x1", minute: 5 },
    ].map(({ minute, ...i }) => ({
      ...i,
      outgoing: false,
      sender: "Camille Fictive",
      timestamp: at(minute),
      sortKey: String(1000 + minute),
      text: "Fictif",
    }));
    await receiveThreads(
      db.pool,
      keyring,
      relayBatchInput.parse({ version: 2, platform: "WhatsApp", account: "compte-fictif", backfill: false, chats, items }),
      "owner",
    );
    const all = (await listThreads(db.pool, keyring, { includeExcluded: true })).threads;
    const byTitle = (title: string) => all.find((t) => t.title === title)!.id;
    // La liaison d'un fil à une fiche a son propre parcours (étape 02) ; ici seul l'ordre de la bande compte.
    await db.pool.query(`UPDATE message_threads SET person_id = $1 WHERE id = ANY($2)`, [
      ids.camille,
      [byTitle("Camille Fictive"), byTitle("Groupe fictif"), byTitle("Fil exclu")],
    ]);
    await db.pool.query(`UPDATE message_threads SET excluded_at = now() WHERE id = $1`, [byTitle("Fil exclu")]);
    const band = await threadsForPerson(db.pool, keyring, ids.camille!);
    expect(band.map((t) => [t.kind, t.title])).toEqual([
      ["direct", "Camille Fictive"],
      ["group", "Groupe fictif"],
    ]);
    expect(await threadsForPerson(db.pool, keyring, ids.dupA!)).toEqual([]);
  });
});
