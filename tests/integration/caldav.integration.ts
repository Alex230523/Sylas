import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getBasicAuthHeaders, makeCalendar } from "tsdav";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { createCalDavRemote } from "@/connectors/caldav/remote";
import { connectICloud } from "@/connectors/calendar-accounts";
import { CalendarAuthError, type CalendarRemote } from "@/domains/calendar/remote";
import { createLocalEvent, getCalendarEvent, listOccurrences } from "@/domains/calendar/events";
import { pullCalendars, pushOutbox } from "@/domains/calendar/sync";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { sampleEvent } from "../support/fake-calendar";

/**
 * L'adaptateur CalDAV (tsdav) contre un VRAI serveur CalDAV : Radicale,
 * lancé pour l'occasion (pip install radicale). Vérifie ce qu'un faux serveur
 * ne prouve pas : découverte du compte, requêtes WebDAV, ETag et réponses 412.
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

describe.skipIf(!available)("CalDAV réel (Radicale)", () => {
  let dir: string;
  let radicale: ChildProcess;
  let base: string;
  let calendarUrl: string;
  let remote: CalendarRemote;
  let db: TestDatabase;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "sylas-radicale-"));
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
    // La collection principale de l'utilisateur naît à sa première requête authentifiée.
    await fetch(`${base}${USER}/`, { method: "PROPFIND", headers: { ...headers, depth: "0" } });
    calendarUrl = `${base}${USER}/agenda/`;
    await makeCalendar({ url: calendarUrl, props: { "d:displayname": "Agenda" }, headers });
    remote = await createCalDavRemote({ serverUrl: base, username: USER, password: PASSWORD });
    db = await createTestDatabase("caldav");
  }, 60_000);

  afterAll(async () => {
    radicale?.kill();
    await db?.drop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("découvre le compte et ses calendriers", async () => {
    const calendars = await remote.listCalendars();
    expect(calendars).toEqual([expect.objectContaining({ url: calendarUrl, displayName: "Agenda" })]);
    expect(calendars[0]!.ctag).toBeTruthy();
  });

  it("refuse un mauvais mot de passe par une erreur d'identifiants", async () => {
    await expect(createCalDavRemote({ serverUrl: base, username: USER, password: "faux" })).rejects.toBeInstanceOf(CalendarAuthError);
  });

  it("écrit, relit et supprime avec des ETag, et refuse une version périmée (412)", async () => {
    const href = `${calendarUrl}essai.ics`;
    const ics = sampleEvent({ uid: "essai@example.test", summary: "Essai", start: "20261105T090000", end: "20261105T100000" });
    const created = await remote.createObject(calendarUrl, href, ics);
    expect(created.status).toBe("ok");
    expect(await remote.createObject(calendarUrl, href, ics)).toEqual({ status: "conflict" });

    const [listed] = await remote.listObjects(calendarUrl);
    expect(listed!.href).toBe(href);
    const [fetched] = await remote.fetchObjects(calendarUrl, [href]);
    expect(fetched!.ics).toContain("SUMMARY:Essai");
    expect(fetched!.etag).toBe(listed!.etag);

    const updated = await remote.updateObject(href, ics.replace("SUMMARY:Essai", "SUMMARY:Essai 2"), listed!.etag);
    expect(updated.status).toBe("ok");
    expect(await remote.updateObject(href, ics, listed!.etag)).toEqual({ status: "conflict" });
    expect(await remote.deleteObject(href, listed!.etag)).toEqual({ status: "conflict" });
    const [current] = await remote.listObjects(calendarUrl);
    expect(await remote.deleteObject(href, current!.etag)).toEqual({ status: "ok", etag: null });
    expect(await remote.deleteObject(href, null)).toEqual({ status: "missing" });
    expect(await remote.listObjects(calendarUrl)).toEqual([]);
  });

  it("fait l'aller-retour complet : branchement, lecture, création dans SYLAS, modification sur « l'iPhone »", async () => {
    const keyring = parseKeyring(`test:${generateKey()}`);
    await connectICloud(db.pool, keyring, { username: USER, password: PASSWORD, serverUrl: base }, "owner");
    await remote.createObject(
      calendarUrl,
      `${calendarUrl}rdv.ics`,
      sampleEvent({ uid: "rdv@example.test", summary: "Rendez-vous", start: "20261106T140000", end: "20261106T150000" }),
    );
    const pull = () => withTransaction(db.pool, (client) => pullCalendars(client, "icloud", remote, { actor: "connector:icloud" }));
    expect(await pull()).toMatchObject({ created: 1 });

    const event = await createLocalEvent(db.pool, { title: "Créé dans SYLAS", startDate: "2026-11-07", startTime: "09:30" }, "owner");
    expect((await pushOutbox(db.pool, "icloud", async () => remote, { actor: "connector:icloud" })).pushed).toBe(1);
    expect((await getCalendarEvent(db.pool, event.id))!.syncState).toBe("synced");
    const onServer = await remote.listObjects(calendarUrl);
    expect(onServer).toHaveLength(2);

    // « L'iPhone » renomme le rendez-vous : la lecture suivante le voit.
    const rdv = onServer.find((o) => o.href.endsWith("rdv.ics"))!;
    const [content] = await remote.fetchObjects(calendarUrl, [rdv.href]);
    await remote.updateObject(rdv.href, content!.ics.replace("SUMMARY:Rendez-vous", "SUMMARY:Rendez-vous (confirmé)"), rdv.etag);
    expect(await pull()).toMatchObject({ updated: 1 });
    const titles = (await listOccurrences(db.pool, new Date("2026-11-06T00:00:00Z"), new Date("2026-11-08T00:00:00Z"))).map((o) => o.title);
    expect(titles).toEqual(["Rendez-vous (confirmé)", "Créé dans SYLAS"]);
  });
});
