import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { createPerson, getPerson } from "@/domains/crm/people";
import { countContactProposals, listContactProposals, type ContactProposal } from "@/domains/crm/proposals";
import { receiveThreads } from "@/domains/messages/bridge";
import { relayBatchInput, setThreadPrivate } from "@/domains/messages/threads";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createItem } from "@/lib/items/items";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Fiches proposées (demande d'Alex du 29/12/2026), contre une vraie base : qui est proposé, qui ne l'est pas,
 * créer, relier, écarter. Personnes et adresses fictives (`example.test`).
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const OWNER = { kind: "owner" } as const;
const services = { keyring: () => keyring };
let n = 0;

async function mail(
  folder: "inbox" | "sent",
  o: { from?: string; name?: string; to?: string; bulk?: boolean; days?: number; list?: boolean; body?: string },
) {
  const key = `p-${++n}`;
  const item = await createItem(
    db.pool,
    { kind: "mail", title: `Sujet ${key}`, source: "mail-a", externalId: key, contextId: null },
    "connector:mail-a",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, from_name, to_addresses, subject, is_bulk,
                                list_id, attachments, received_at, body_text)
     VALUES ($1, 'mail-a', $2, $2, $3, $4, $5, $6, 'Sujet', $7, $8, '[]', now() - make_interval(days => $9), $10)`,
    [
      item.id,
      key,
      folder,
      o.from ?? "alex@example.test",
      o.name ?? null,
      JSON.stringify(o.to ? [{ address: o.to, name: null }] : []),
      o.bulk ?? false,
      o.list ? "liste.example.test" : null,
      o.days ?? 1,
      o.body ?? null,
    ],
  );
}
/** Un échange dans les deux sens avec cette adresse. */
async function exchange(address: string, name: string | undefined, received = 1, sent = 1, body?: string) {
  for (let i = 0; i < received; i++) await mail("inbox", { from: address, name, body });
  for (let i = 0; i < sent; i++) await mail("sent", { to: address });
}
async function conversation(chat: string, title: string, o: { reply?: boolean; type?: "single" | "group" } = {}) {
  const at = (minute: number) => new Date(Date.now() - (60 - minute) * 60_000).toISOString();
  const items = [{ chat, id: `${chat}-1`, outgoing: false, sender: title, timestamp: at(1), sortKey: "1001", text: "Bonjour (fictif)" }];
  if (o.reply ?? true)
    items.push({ chat, id: `${chat}-2`, outgoing: true, sender: "Alex", timestamp: at(2), sortKey: "1002", text: "Réponse (fictive)" });
  await receiveThreads(
    db.pool,
    keyring,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-fictif-1",
      backfill: false,
      chats: [{ id: chat, type: o.type ?? "single", title }],
      items,
    }),
    "owner",
  );
  return (await db.pool.query<{ id: string }>("SELECT id FROM message_threads ORDER BY created_at DESC, id DESC LIMIT 1")).rows[0]!.id;
}
const list = () => listContactProposals(db.pool, keyring);
const first = (p: ContactProposal) => p.sources[0]!;
const sources = async () =>
  (await list()).map((p) => (first(p).kind === "mail" ? first(p).source : `${p.givenName} ${p.familyName}`.trim() || first(p).phone));

beforeAll(async () => {
  db = await createTestDatabase("contacts_proposes");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-a', 'gmail', 'A', false, '{"address": "alex@example.test"}')`,
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("fiches proposées : qui est proposé", () => {
  it("rien au départ", async () => {
    expect(await list()).toEqual([]);
    expect(await countContactProposals(db.pool)).toBe(0);
  });

  it("propose une adresse avec qui Alex échange dans les deux sens, avec son nom et ses comptes", async () => {
    await exchange("camille@example.test", "Camille Fictive", 3, 2);
    const [p] = await list();
    expect(p).toMatchObject({
      key: "mail:camille@example.test",
      sources: [{ key: "mail:camille@example.test", kind: "mail", source: "camille@example.test", received: 3, sent: 2 }],
      nameKind: "person",
      givenName: "Camille",
      familyName: "Fictive",
      received: 3,
      sent: 2,
      match: null,
    });
  });

  it("ne propose ni un sens unique, ni un envoi en nombre, ni une adresse automatique, ni Alex lui-même", async () => {
    await mail("inbox", { from: "jamais-repondu@example.test", name: "Jamais Répondu" });
    await mail("sent", { to: "jamais-recu@example.test" });
    await mail("inbox", { from: "lettre@example.test", name: "Lettre", bulk: true });
    await mail("sent", { to: "lettre@example.test" });
    await mail("inbox", { from: "liste@example.test", name: "Liste", list: true });
    await mail("sent", { to: "liste@example.test" });
    await exchange("no-reply@example.test", "Robot");
    await exchange("alex@example.test", "Alex");
    expect(await sources()).toEqual(["camille@example.test"]);
  });

  it("ne propose pas une adresse qui a déjà une fiche, ni un échange de plus de deux ans", async () => {
    await createPerson(
      db.pool,
      { givenName: "Lou", familyName: "Fictive", emails: [{ label: null, value: "lou@example.test" }], inICloud: false },
      "owner",
    );
    await exchange("lou@example.test", "Lou Fictive");
    await mail("inbox", { from: "ancien@example.test", name: "Ancien Fictif", days: 800 });
    await mail("sent", { to: "ancien@example.test", days: 800 });
    expect(await sources()).toEqual(["camille@example.test"]);
  });

  it("propose une conversation directe où chacun a écrit ; pas un groupe, pas un fil sans réponse, pas un fil privé", async () => {
    await conversation("fil-sam", "Sam Fictif");
    await conversation("fil-groupe", "Groupe fictif", { type: "group" });
    await conversation("fil-muet", "Muet Fictif", { reply: false });
    const secret = await conversation("fil-prive", "Privée Fictive");
    await setThreadPrivate(db.pool, { id: secret, value: true }, "owner");
    expect(await sources()).toEqual(["camille@example.test", "Sam Fictif"]);
    const sam = (await list()).find((p) => first(p).kind === "thread")!;
    expect(sam).toMatchObject({ received: 1, sent: 1, sources: [{ source: "WhatsApp", phone: null }] });
    expect(await countContactProposals(db.pool)).toBe(2);
  });

  it("un numéro donné pour nom reste un numéro : pas de nom inventé", async () => {
    await conversation("fil-numero", "+32 470 00 00 00");
    const p = (await list()).find((x) => first(x).phone);
    expect(p).toMatchObject({ givenName: "", familyName: "", sources: [{ phone: "+32 470 00 00 00" }] });
  });

  it("signale une fiche qui porte déjà ce nom", async () => {
    await exchange("lou.autre@example.test", "FICTIVE Lou");
    const p = (await list()).find((x) => first(x).source === "lou.autre@example.test")!;
    expect(p.match?.name).toBe("Lou Fictive");
    // « FICTIVE Lou » : les capitales redeviennent lisibles, le nom de famille passe en second.
    expect(p).toMatchObject({ givenName: "Lou", familyName: "Fictive", written: "FICTIVE Lou", doubt: null });
  });
});

describe("fiches proposées : décider", () => {
  it("crée les fiches cochées, avec le nom corrigé, et relie la conversation", async () => {
    const sam = (await list()).find((p) => p.givenName === "Sam")!;
    const result = await runAction(
      db.pool,
      OWNER,
      "crm.proposals.accept",
      {
        entries: [
          { keys: ["mail:camille@example.test"], givenName: "Camille", familyName: "Fictive-Corrigée" },
          { keys: [sam.key], givenName: "Sam", familyName: "Fictif" },
        ],
        inICloud: false,
      },
      {},
      services,
    );
    expect(result).toEqual({ created: 2 });
    const camille = (
      await db.pool.query<{ id: string }>("SELECT person_item_id AS id FROM crm_emails WHERE email = 'camille@example.test'")
    ).rows[0]!;
    expect(await getPerson(db.pool, camille.id)).toMatchObject({
      givenName: "Camille",
      familyName: "Fictive-Corrigée",
      syncState: "local",
    });
    const linked = await db.pool.query<{ title: string }>(
      "SELECT i.title FROM message_threads t JOIN items i ON i.id = t.person_id WHERE t.id = $1",
      [sam.key.slice(7)],
    );
    expect(linked.rows[0]?.title).toBe("Sam Fictif");
    expect(await sources()).not.toContain("camille@example.test");
    expect(await sources()).not.toContain("Sam Fictif");
  });

  it("refuse une fiche sans nom pour une conversation, et n'écrit rien du lot", async () => {
    const numero = (await list()).find((p) => first(p).phone)!;
    const before = (await db.pool.query("SELECT 1 FROM crm_people")).rowCount;
    await expect(
      runAction(
        db.pool,
        OWNER,
        "crm.proposals.accept",
        {
          entries: [
            { keys: ["mail:lou.autre@example.test"], givenName: "Lou", familyName: "Autre" },
            { keys: [numero.key], givenName: "", familyName: "" },
          ],
          inICloud: false,
        },
        {},
        services,
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect((await db.pool.query("SELECT 1 FROM crm_people")).rowCount).toBe(before);
  });

  it("crée la fiche d'un numéro avec le nom donné par Alex, numéro compris", async () => {
    const numero = (await list()).find((p) => first(p).phone)!;
    await runAction(
      db.pool,
      OWNER,
      "crm.proposals.accept",
      { entries: [{ keys: [numero.key], givenName: "Noé", familyName: "Fictif" }], inICloud: false },
      {},
      services,
    );
    const row = (
      await db.pool.query<{ phones: { value: string }[] }>(
        "SELECT p.phones FROM message_threads t JOIN crm_people p ON p.item_id = t.person_id WHERE t.id = $1",
        [numero.key.slice(7)],
      )
    ).rows[0]!;
    expect(row.phones.map((x) => x.value)).toEqual(["+32 470 00 00 00"]);
  });

  it("refuse une adresse qui a reçu une fiche entre-temps", async () => {
    await expect(
      runAction(
        db.pool,
        OWNER,
        "crm.proposals.accept",
        { entries: [{ keys: ["mail:camille@example.test"], givenName: "Camille", familyName: "Bis" }], inICloud: false },
        {},
        services,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("relie une proposition à la fiche qui existe : l'adresse s'y ajoute, sans doublon", async () => {
    const p = (await list()).find((x) => first(x).source === "lou.autre@example.test")!;
    await runAction(db.pool, OWNER, "crm.proposals.attach", { keys: [p.key], personId: p.match!.id }, {}, services);
    const lou = await getPerson(db.pool, p.match!.id);
    expect(lou?.emails.map((e) => e.value).sort()).toEqual(["lou.autre@example.test", "lou@example.test"]);
    expect(await sources()).not.toContain("lou.autre@example.test");
  });

  it("écarte une proposition : elle ne revient plus, même après un nouvel échange", async () => {
    await exchange("ecartee@example.test", "Écartée Fictive");
    expect(await sources()).toContain("ecartee@example.test");
    await runAction(db.pool, OWNER, "crm.proposals.dismiss", { keys: ["mail:ecartee@example.test"] }, {}, services);
    await exchange("ecartee@example.test", "Écartée Fictive");
    expect(await sources()).not.toContain("ecartee@example.test");
  });

  it("les événements ne portent que des nombres", async () => {
    const events = (
      await db.pool.query<{ payload: object }>("SELECT payload FROM events WHERE type = 'crm.proposals_decided' ORDER BY occurred_at")
    ).rows;
    expect(events.map((e) => e.payload)).toEqual([
      { created: 2, attached: 0, dismissed: 0 },
      { created: 1, attached: 0, dismissed: 0 },
      { created: 0, attached: 1, dismissed: 0 },
      { created: 0, attached: 0, dismissed: 1 },
    ]);
    expect(JSON.stringify(events)).not.toContain("example.test");
  });

  it("un agent ne décide rien seul", async () => {
    const { acceptProposalsAction, attachProposalAction, dismissProposalsAction } = await import("@/actions/crm");
    for (const action of [acceptProposalsAction, attachProposalAction, dismissProposalsAction]) expect(action.agents).toBe("validation");
  });
});

describe("fiches proposées : lecture critique, regroupement, signature et projet (1er janvier 2027)", () => {
  const SIGNED = "Bonjour,\n\nVoici le devis demandé.\n\nBien à vous,\n\nLaura Démo\nCheffe de projet | Société Fictive\n+32 470 00 00 01";

  it("réunit deux adresses et une conversation du même nom en une seule ligne, et lit la signature", async () => {
    await exchange("laura.demo@societe-fictive.example.test", "DÉMO Laura", 4, 2, SIGNED);
    await exchange("laura.d@example.test", "Laura Démo", 1, 1);
    await conversation("fil-laura", "Laura Demo");
    const laura = (await list()).filter((p) => p.familyName.startsWith("D") && p.givenName === "Laura");
    expect(laura).toHaveLength(1);
    expect(laura[0]).toMatchObject({
      givenName: "Laura",
      familyName: "Démo",
      organization: "Société Fictive",
      organizationFrom: "signature",
      jobTitle: "Cheffe de projet",
      jobTitleFrom: "signature",
      received: 6,
      sent: 4,
    });
    // La source la plus active d'abord ; les trois y sont.
    expect(laura[0]!.sources.map((x) => (x.kind === "mail" ? x.source : x.kind))).toEqual([
      "laura.demo@societe-fictive.example.test",
      "laura.d@example.test",
      "thread",
    ]);
  });

  it("créer la ligne fait UNE fiche : les adresses, la conversation, l'organisation, la fonction et le rôle dans le projet", async () => {
    const laura = (await list()).find((p) => p.givenName === "Laura" && p.sources.length === 3)!;
    const before = (await db.pool.query("SELECT 1 FROM crm_people")).rowCount!;
    await runAction(
      db.pool,
      OWNER,
      "crm.proposals.accept",
      {
        entries: [
          {
            keys: laura.sources.map((x) => x.key),
            givenName: laura.givenName,
            familyName: laura.familyName,
            organization: laura.organization,
            jobTitle: laura.jobTitle,
            role: { contextId: "tigerstorm", typeId: "partenaire" },
          },
        ],
        inICloud: false,
      },
      {},
      services,
    );
    expect((await db.pool.query("SELECT 1 FROM crm_people")).rowCount).toBe(before + 1);
    const id = (await db.pool.query<{ id: string }>("SELECT person_item_id AS id FROM crm_emails WHERE email = 'laura.d@example.test'"))
      .rows[0]!.id;
    const person = (await getPerson(db.pool, id))!;
    expect(person).toMatchObject({ givenName: "Laura", familyName: "Démo", organization: "Société Fictive", jobTitle: "Cheffe de projet" });
    expect(person.emails.map((e) => e.value).sort()).toEqual(["laura.d@example.test", "laura.demo@societe-fictive.example.test"]);
    const thread = laura.sources.find((x) => x.kind === "thread")!;
    expect(
      (await db.pool.query("SELECT 1 FROM message_threads WHERE id = $1 AND person_id = $2", [thread.key.slice(7), id])).rowCount,
    ).toBe(1);
    expect(
      (
        await db.pool.query(
          "SELECT 1 FROM crm_person_roles WHERE person_item_id = $1 AND type_id = 'partenaire' AND context_id = 'tigerstorm'",
          [id],
        )
      ).rowCount,
    ).toBe(1);
    expect((await list()).some((p) => p.givenName === "Laura")).toBe(false);
  });

  it("marque une entreprise au lieu de lui inventer un prénom ; sa fiche se crée avec l'organisation seule", async () => {
    await exchange("compta@engie-fictif.example.test", "Facturation ENGIE Fictif", 2, 1);
    const org = (await list()).find((p) => first(p).source === "compta@engie-fictif.example.test")!;
    expect(org).toMatchObject({
      nameKind: "organization",
      givenName: "",
      familyName: "",
      organization: "Facturation Engie Fictif",
      doubt: "Entreprise ?",
      match: null,
    });
    await runAction(
      db.pool,
      OWNER,
      "crm.proposals.accept",
      { entries: [{ keys: [org.key], givenName: "", familyName: "", organization: org.organization }], inICloud: false },
      {},
      services,
    );
    const id = (
      await db.pool.query<{ id: string }>("SELECT person_item_id AS id FROM crm_emails WHERE email = 'compta@engie-fictif.example.test'")
    ).rows[0]!.id;
    expect(await getPerson(db.pool, id)).toMatchObject({ givenName: null, familyName: null, organization: "Facturation Engie Fictif" });
  });

  it("deux personnes au même prénom seul ne sont pas réunies ; un rôle sur un projet inconnu annule tout", async () => {
    await exchange("sam.un@example.test", "Sam", 1, 1);
    await exchange("sam.deux@example.test", "Sam", 1, 1);
    expect((await list()).filter((p) => p.givenName === "Sam" && !p.familyName)).toHaveLength(2);
    const before = (await db.pool.query("SELECT 1 FROM crm_people")).rowCount;
    await expect(
      runAction(
        db.pool,
        OWNER,
        "crm.proposals.accept",
        {
          entries: [
            {
              keys: ["mail:sam.un@example.test"],
              givenName: "Sam",
              familyName: "Un",
              role: { contextId: "projet-inconnu", typeId: "partenaire" },
            },
          ],
          inICloud: false,
        },
        {},
        services,
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect((await db.pool.query("SELECT 1 FROM crm_people")).rowCount).toBe(before);
  });

  it("relier un groupe à une fiche qui existe y met toutes ses sources", async () => {
    const existing = await createPerson(db.pool, { givenName: "Nico", familyName: "Témoin", inICloud: false }, "owner");
    await exchange("nico.t@example.test", "Nico Témoin", 1, 1);
    await exchange("n.temoin@example.test", "TÉMOIN Nico", 1, 1);
    const nico = (await list()).find((p) => p.givenName === "Nico")!;
    expect(nico.sources).toHaveLength(2);
    expect(nico.match?.id).toBe(existing.id);
    await runAction(db.pool, OWNER, "crm.proposals.attach", { keys: nico.sources.map((x) => x.key), personId: existing.id }, {}, services);
    expect((await getPerson(db.pool, existing.id))!.emails.map((e) => e.value).sort()).toEqual([
      "n.temoin@example.test",
      "nico.t@example.test",
    ]);
  });
});
