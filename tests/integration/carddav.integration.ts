import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getBasicAuthHeaders } from "tsdav";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { createCardDavRemote } from "@/connectors/carddav/remote";
import { connectContacts, CONTACTS_CONNECTOR_ID } from "@/connectors/contacts-accounts";
import { ContactsAuthError, type ContactsRemote } from "@/domains/crm/remote";
import { createPerson, getPerson, listPeople, updatePerson } from "@/domains/crm/people";
import { pullContacts, pushContactOutbox } from "@/domains/crm/sync";
import { parseVCard } from "@/domains/crm/vcard";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { sampleCard } from "../support/fake-contacts";

/**
 * L'adaptateur CardDAV (tsdav) contre un VRAI serveur CardDAV : Radicale,
 * comme pour l'agenda (caldav.integration.ts). Vérifie ce qu'un faux serveur
 * ne prouve pas : découverte du carnet, PROPFIND, multiget, ETag et 412.
 *
 * En CI, SYLAS_TEST_CALDAV=1 rend Radicale obligatoire ; en local, le test
 * est sauté si Radicale n'est pas installé.
 */
const available = spawnSync("python3", ["-c", "import radicale"]).status === 0;
const required = process.env.SYLAS_TEST_CALDAV === "1";
if (required && !available) throw new Error("SYLAS_TEST_CALDAV=1 mais Radicale n'est pas installé (pip install radicale)");

const USER = "alex";
const PASSWORD = "mot-de-passe-de-test";

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as { port: number }).port;
      probe.close(() => resolve(port));
    });
  });
}

describe.skipIf(!available)("CardDAV réel (Radicale)", () => {
  let dir: string;
  let radicale: ChildProcess;
  let base: string;
  let bookUrl: string;
  let remote: ContactsRemote;
  let db: TestDatabase;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "sylas-radicale-carddav-"));
    const port = await freePort();
    base = `http://127.0.0.1:${port}/`;
    writeFileSync(join(dir, "users"), `${USER}:${PASSWORD}\n`);
    writeFileSync(
      join(dir, "config"),
      [
        "[server]",
        `hosts = 127.0.0.1:${port}`,
        "[auth]",
        "type = htpasswd",
        `htpasswd_filename = ${join(dir, "users")}`,
        "htpasswd_encryption = plain",
        "[storage]",
        `filesystem_folder = ${join(dir, "collections")}`,
        "[rights]",
        "type = owner_only",
        "[logging]",
        "level = warning",
      ].join("\n"),
    );
    radicale = spawn("python3", ["-m", "radicale", "--config", join(dir, "config")], { stdio: "ignore" });
    for (let i = 0; i < 100; i++) {
      const ok = await fetch(base).then(
        () => true,
        () => false,
      );
      if (ok) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const headers = getBasicAuthHeaders({ username: USER, password: PASSWORD });
    await fetch(`${base}${USER}/`, { method: "PROPFIND", headers: { ...headers, depth: "0" } });
    bookUrl = `${base}${USER}/contacts/`;
    // Carnet d'adresses créé par un MKCOL étendu (RFC 5689), comme le ferait iCloud pour « Card ».
    const created = await fetch(bookUrl, {
      method: "MKCOL",
      headers: { ...headers, "content-type": "application/xml; charset=utf-8" },
      body: `<?xml version="1.0" encoding="utf-8"?>
<D:mkcol xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:set><D:prop>
    <D:resourcetype><D:collection/><C:addressbook/></D:resourcetype>
    <D:displayname>Contacts</D:displayname>
  </D:prop></D:set>
</D:mkcol>`,
    });
    if (!created.ok) throw new Error(`MKCOL refusé : HTTP ${created.status}`);
    remote = await createCardDavRemote({ serverUrl: base, username: USER, password: PASSWORD });
    db = await createTestDatabase("carddav");
  }, 60_000);

  afterAll(async () => {
    radicale?.kill();
    await db?.drop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("découvre le compte et son carnet", async () => {
    const books = await remote.listAddressBooks();
    expect(books).toEqual([expect.objectContaining({ url: bookUrl, displayName: "Contacts" })]);
  });

  it("refuse un mauvais mot de passe par une erreur d'identifiants", async () => {
    await expect(createCardDavRemote({ serverUrl: base, username: USER, password: "faux" })).rejects.toBeInstanceOf(ContactsAuthError);
  });

  it("écrit, relit et supprime avec des ETag, et refuse une version périmée (412)", async () => {
    const href = `${bookUrl}essai.vcf`;
    const vcard = sampleCard({ uid: "essai", given: "Essai", family: "Carte", emails: ["essai@example.test"] });
    expect((await remote.createCard(bookUrl, href, vcard)).status).toBe("ok");
    expect(await remote.createCard(bookUrl, href, vcard)).toEqual({ status: "conflict" });
    const [listed] = await remote.listCards(bookUrl);
    expect(listed!.href).toBe(href);
    const [fetched] = await remote.fetchCards(bookUrl, [href]);
    expect(parseVCard(fetched!.vcard)).toMatchObject({ uid: "essai", givenName: "Essai" });
    expect(fetched!.etag).toBe(listed!.etag);
    expect((await remote.updateCard(href, vcard.replace("FN:Essai Carte", "FN:Essai Carte 2"), listed!.etag)).status).toBe("ok");
    expect(await remote.updateCard(href, vcard, listed!.etag)).toEqual({ status: "conflict" });
    expect(await remote.deleteCard(href, listed!.etag)).toEqual({ status: "conflict" });
    const [current] = await remote.listCards(bookUrl);
    expect(await remote.deleteCard(href, current!.etag)).toEqual({ status: "ok", etag: null });
    expect(await remote.deleteCard(href, null)).toEqual({ status: "missing" });
    expect(await remote.listCards(bookUrl)).toEqual([]);
  });

  it("fait l'aller-retour complet : branchement, lecture, création dans SYLAS, modification sur « l'iPhone »", async () => {
    const keyring = parseKeyring(`test:${generateKey()}`);
    await connectContacts(db.pool, keyring, { username: USER, password: PASSWORD, serverUrl: base }, "owner");
    await remote.createCard(
      bookUrl,
      `${bookUrl}marie.vcf`,
      sampleCard({ uid: "marie", given: "Marie", family: "Radicale", emails: ["marie@example.test"] }),
    );
    const actor = `connector:${CONTACTS_CONNECTOR_ID}` as const;
    const pull = () => withTransaction(db.pool, (client) => pullContacts(client, CONTACTS_CONNECTOR_ID, remote, { actor }));
    expect(await pull()).toMatchObject({ created: 1 });

    const created = await createPerson(
      db.pool,
      { givenName: "Créée", familyName: "Dans SYLAS", emails: [{ label: "perso", value: "creee@example.test" }] },
      "owner",
    );
    expect((await pushContactOutbox(db.pool, CONTACTS_CONNECTOR_ID, async () => remote, { actor })).pushed).toBe(1);
    expect((await getPerson(db.pool, created.id))!.syncState).toBe("synced");
    expect(await remote.listCards(bookUrl)).toHaveLength(2);

    const marie = (await listPeople(db.pool, { q: "Radicale" }))[0]!;
    await updatePerson(db.pool, marie.id, { jobTitle: "Arbitre" }, "owner");
    expect((await pushContactOutbox(db.pool, CONTACTS_CONNECTOR_ID, async () => remote, { actor })).pushed).toBe(1);
    const [card] = await remote.fetchCards(bookUrl, [`${bookUrl}marie.vcf`]);
    expect(parseVCard(card!.vcard).jobTitle).toBe("Arbitre");

    // « L'iPhone » change l'organisation : la lecture suivante le voit.
    await remote.updateCard(card!.href, card!.vcard.replace("TITLE:Arbitre", "TITLE:Arbitre\r\nORG:Club Radicale;"), card!.etag);
    expect(await pull()).toMatchObject({ updated: 1 });
    expect((await getPerson(db.pool, marie.id))!.organization).toBe("Club Radicale");
  });

  it("plan unique 35 : fusion avec accord, suppression de la carte en double, puis annulation qui la recrée", async () => {
    const actor = `connector:${CONTACTS_CONNECTOR_ID}` as const;
    const pull = () => withTransaction(db.pool, (client) => pullContacts(client, CONTACTS_CONNECTOR_ID, remote, { actor }));
    const push = () => pushContactOutbox(db.pool, CONTACTS_CONNECTOR_ID, async () => remote, { actor });
    await remote.createCard(
      bookUrl,
      `${bookUrl}marie-bis.vcf`,
      sampleCard({ uid: "marie-bis", given: "Marie", family: "Radicale", emails: ["Marie@Example.test"], birthday: "1990-12-03" }),
    );
    await pull();
    const [first, second] = (await listPeople(db.pool, { q: "Marie Radicale" })).sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );
    const merge = await mergePeople(db.pool, { keepId: first!.id, dropId: second!.id, deleteRemote: true }, "owner");
    expect((await push()).pushed).toBe(2);
    const hrefs = (await remote.listCards(bookUrl)).map((c) => c.href);
    expect(hrefs).toContain(`${bookUrl}marie.vcf`);
    expect(hrefs).not.toContain(`${bookUrl}marie-bis.vcf`);
    const [kept] = await remote.fetchCards(bookUrl, [`${bookUrl}marie.vcf`]);
    expect(parseVCard(kept!.vcard).birthday).toEqual({ month: 12, day: 3, year: 1990 });
    await undoMerge(db.pool, merge.mergeId, "owner");
    expect((await push()).pushed).toBe(2);
    expect((await remote.listCards(bookUrl)).map((c) => c.href)).toContain(`${bookUrl}marie-bis.vcf`);
    await pull();
    expect((await getPerson(db.pool, second!.id))!.syncState).toBe("synced");
  });
});
