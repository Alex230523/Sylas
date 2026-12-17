import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { createLogger } from "@/lib/logger";
import { listCalendars } from "@/domains/calendar/calendars";
import { CalendarAuthError } from "@/domains/calendar/remote";
import type { CalDavCredentials } from "@/connectors/caldav/remote";
import { startGoogleCalendarConnection } from "@/connectors/google-accounts";
import { googleCalDavConnector } from "@/connectors/google-caldav";
import { finishMailConnection } from "@/connectors/mail-accounts";
import { saveOAuthApp } from "@/connectors/oauth";
import { finishOAuthReturn, OAuthReturnError } from "@/connectors/oauth-return";
import { runConnectorSync } from "@/connectors/runner";
import { getConnector, readSecrets } from "@/connectors/store";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeCalendarServer, sampleEvent } from "../support/fake-calendar";
import { FakeMailProviders } from "../support/fake-mail";

/**
 * Google Agenda (lot 20) : aller-retour OAuth avec la seule portée de
 * l'agenda, retour commun aux mails, connecteur CalDAV avec jeton Bearer
 * renouvelé — contre le faux fournisseur OAuth des mails et le faux serveur
 * CalDAV de l'agenda.
 */
let db: TestDatabase;
let fake: FakeMailProviders;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const redirectUri = "https://sylas.example.test/api/mail/oauth/retour";
const userinfoUrl = "https://userinfo.example.test/v1/userinfo";
const server = new FakeCalendarServer("https://caldav.example.test/google/");
const seen: CalDavCredentials[] = [];
/** Jetons que le faux Google Agenda refuse (révoqués). */
const revoked = new Set<string>();
/** Portée renvoyée par le faux Google à l'échange du code (null : aucune, comme le faux serveur). */
let grantedScope: string | null = null;

const createRemote = async (credentials: CalDavCredentials) => {
  seen.push(credentials);
  if ("accessToken" in credentials && revoked.has(credentials.accessToken)) throw new CalendarAuthError();
  return server;
};

/** Ajoute au faux fournisseur OAuth ce qu'il n'a pas : l'adresse du compte, et la portée accordée. */
const fakeFetch: typeof fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === userinfoUrl) {
    const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
    if (!fake.validAccessTokens.has(token)) return new Response("{}", { status: 401 });
    return Response.json({ email: "Alex.Agenda@example.test", email_verified: true });
  }
  const response = await fetch(input, init);
  if (grantedScope === null || !url.endsWith("/token")) return response;
  return Response.json({ ...((await response.json()) as object), scope: grantedScope }, { status: response.status });
};

const deps = () => ({ endpoints: fake.endpoints("google"), fetch: fakeFetch, userinfoUrl, createRemote, serverUrl: server.baseUrl });

async function connect(input: { contextId?: string | null; connectorId?: string } = {}) {
  const { authorizeUrl } = await startGoogleCalendarConnection(db.pool, keyring, input, redirectUri, {
    endpoints: fake.endpoints("google"),
  });
  const { code, state } = fake.approve(authorizeUrl, "google");
  return { authorizeUrl, state, code };
}

beforeAll(async () => {
  db = await createTestDatabase("google_agenda");
  fake = await new FakeMailProviders().start();
  await saveOAuthApp(
    db.pool,
    keyring,
    { provider: "google", clientId: fake.clients.google.id, clientSecret: fake.clients.google.secret },
    "owner",
  );
  const home = server.addCalendar("principal", "Alex", { color: "#039BE5" });
  server.putDirectly(
    home,
    "match.ics",
    sampleEvent({ uid: "match@example.test", summary: "Match", start: "20261219T140000", end: "20261219T160000" }),
  );
});

afterAll(async () => {
  await fake?.stop();
  await db?.drop();
});

describe("branchement d'un agenda Google", () => {
  it("ne demande que l'agenda et l'adresse, jamais les mails, avec PKCE", async () => {
    const { authorizeUrl } = await connect();
    const url = new URL(authorizeUrl);
    expect(url.searchParams.get("scope")!.split(" ")).toEqual([
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/userinfo.email",
    ]);
    expect(url.searchParams.get("include_granted_scopes")).toBe("false");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(redirectUri);
  });

  it("revient par le retour des mails, essaie l'agenda, puis crée le connecteur et ses calendriers", async () => {
    const { state, code } = await connect({ contextId: "perso" });
    const result = await finishOAuthReturn(db.pool, keyring, { state, code, error: null }, { redirectUri, actor: "owner", deps: deps() });
    expect(result).toEqual({ purpose: "calendar", connectorId: "gcal-alex-agenda-example-test" });

    const row = (await getConnector(db.pool, result.connectorId))!;
    expect(row).toMatchObject({ kind: "google-caldav", enabled: true, context_id: "perso" });
    expect(row.config).toEqual({ address: "alex.agenda@example.test", serverUrl: server.baseUrl });
    // Le jeton est chiffré en base, et c'est lui (Bearer) qui a ouvert l'agenda, pas un mot de passe.
    const secrets = (await readSecrets(db.pool, keyring, result.connectorId)) as { refreshToken: string; accessToken: string };
    expect(secrets.refreshToken).toMatch(/^refresh-/);
    expect(seen.at(-1)).toEqual({ serverUrl: server.baseUrl, accessToken: secrets.accessToken });
    const raw = await db.pool.query<{ secrets_encrypted: string }>(`SELECT secrets_encrypted FROM connectors WHERE id = $1`, [
      result.connectorId,
    ]);
    expect(raw.rows[0]!.secrets_encrypted).not.toContain(secrets.refreshToken);

    const calendars = (await listCalendars(db.pool)).filter((c) => c.connectorId === result.connectorId);
    expect(calendars).toMatchObject([{ displayName: "Alex", writable: true, contextId: "perso" }]);
    const audit = (await listAudit(db.pool, { limit: 5 })).find((a) => a.action === "calendar.account_connected")!;
    expect(audit).toMatchObject({ target: result.connectorId, details: { provider: "google", calendars: 1, reconnected: false } });
    expect(JSON.stringify(audit)).not.toContain("alex.agenda");
  });

  it("ne branche pas deux fois le même compte : un second passage reconnecte", async () => {
    const { state, code } = await connect();
    const result = await finishOAuthReturn(db.pool, keyring, { state, code, error: null }, { redirectUri, actor: "owner", deps: deps() });
    expect(result.connectorId).toBe("gcal-alex-agenda-example-test");
    expect((await db.pool.query(`SELECT 1 FROM connectors WHERE kind = 'google-caldav'`)).rowCount).toBe(1);
    // Le contexte choisi la première fois est gardé.
    expect((await getConnector(db.pool, result.connectorId))!.context_id).toBe("perso");
  });

  it("refuse un accès sans la case de l'agenda, et ramène sur Réglages › Agenda", async () => {
    grantedScope = "https://www.googleapis.com/auth/userinfo.email";
    try {
      const { state, code } = await connect();
      const error = await finishOAuthReturn(
        db.pool,
        keyring,
        { state, code, error: null },
        { redirectUri, actor: "owner", deps: deps() },
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(OAuthReturnError);
      expect((error as OAuthReturnError).purpose).toBe("calendar");
      expect((error as OAuthReturnError).message).toMatch(/accès à l'agenda/);
    } finally {
      grantedScope = null;
    }
  });

  it("un retour d'agenda n'est jamais pris pour une boîte mail (et l'état reste à usage unique)", async () => {
    const { state, code } = await connect();
    await expect(finishMailConnection(db.pool, keyring, { state, code, error: null }, { redirectUri, actor: "owner" })).rejects.toThrow(
      /Réglages › Mails/,
    );
    await expect(
      finishOAuthReturn(db.pool, keyring, { state, code, error: null }, { redirectUri, actor: "owner", deps: deps() }),
    ).rejects.toThrow(/inconnue ou expirée/);
  });
});

describe("synchronisation Google Agenda", () => {
  const definition = () => googleCalDavConnector({ createRemote, endpoints: fake.endpoints("google"), fetch: fakeFetch });

  it("lit les événements avec le jeton, et renouvelle un jeton refusé avant de réessayer", async () => {
    const id = "gcal-alex-agenda-example-test";
    const before = (await readSecrets(db.pool, keyring, id)) as { accessToken: string };
    revoked.add(before.accessToken);
    const outcome = await runConnectorSync(db.pool, keyring, (await getConnector(db.pool, id))!, definition(), logger, "manual");
    expect(outcome).toMatchObject({ status: "ok", created: 1 });
    const after = (await readSecrets(db.pool, keyring, id)) as { accessToken: string };
    expect(after.accessToken).not.toBe(before.accessToken);
    expect(seen.at(-1)).toEqual({ serverUrl: server.baseUrl, accessToken: after.accessToken });
  });

  it("passe « à réautoriser » quand Google refuse aussi le jeton renouvelé", async () => {
    const id = "gcal-alex-agenda-example-test";
    const failing = googleCalDavConnector({
      createRemote: async () => {
        throw new CalendarAuthError();
      },
      endpoints: fake.endpoints("google"),
      fetch: fakeFetch,
    });
    const outcome = await runConnectorSync(db.pool, keyring, (await getConnector(db.pool, id))!, failing, logger, "manual");
    expect(outcome.status).toBe("error");
    const row = (await getConnector(db.pool, id))!;
    expect(row.status).toBe("needs_auth");
    expect(row.last_error).toMatch(/Réglages › Agenda/);
  });
});
