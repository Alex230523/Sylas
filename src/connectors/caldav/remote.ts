import {
  calendarMultiGet,
  calendarQuery,
  createAccount,
  createObject,
  deleteObject,
  fetchCalendars,
  getBasicAuthHeaders,
  updateObject,
} from "tsdav";
import {
  CalendarAuthError,
  type CalendarRemote,
  type RemoteCalendarInfo,
  type RemoteObject,
  type RemoteObjectRef,
  type WriteResult,
} from "../../domains/calendar/remote";

/**
 * Adaptateur CalDAV (RFC 4791) du module Agenda, avec la bibliothèque tsdav.
 *
 * Testé contre iCloud (https://caldav.icloud.com, identifiant Apple + mot de
 * passe d'application) et Radicale, serveur CalDAV libre utilisé par les tests
 * d'intégration (tests/integration/caldav.integration.ts).
 *
 * Toutes les requêtes passent par `guardedFetch` : délai maximal (signal du
 * runner) et détection d'un refus d'identifiants (HTTP 401) où qu'il arrive.
 * Les secrets ne sortent jamais d'ici : ni journal, ni message d'erreur.
 */
export type CalDavCredentials =
  | { serverUrl: string; username: string; password: string }
  /** Google Agenda (lot 20) : jeton OAuth au lieu d'un mot de passe ; il est renouvelé par le connecteur, pas ici. */
  | { serverUrl: string; accessToken: string };

/** En-tête d'authentification : Basic (iCloud, Radicale) ou Bearer (Google). */
export function davAuthHeaders(credentials: CalDavCredentials): Record<string, string> {
  return "accessToken" in credentials
    ? { authorization: `Bearer ${credentials.accessToken}` }
    : getBasicAuthHeaders({ username: credentials.username, password: credentials.password });
}

const ICS_TYPE = "text/calendar; charset=utf-8";
const EVENTS_ONLY = [{ "comp-filter": { _attributes: { name: "VCALENDAR" }, "comp-filter": { _attributes: { name: "VEVENT" } } } }];

/** Texte d'une propriété WebDAV telle que la renvoie xml-js (chaîne, `_text` ou `_cdata`). */
function davText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const v = value as { _text?: unknown; _cdata?: unknown };
    if (typeof v._cdata === "string") return v._cdata;
    if (typeof v._text === "string") return v._text;
  }
  return null;
}

function writeResult(response: Response): WriteResult {
  if (response.ok) return { status: "ok", etag: response.headers.get("etag") };
  switch (response.status) {
    case 412:
      return { status: "conflict" };
    case 404:
    case 410:
      return { status: "missing" };
    case 403:
      return { status: "forbidden" };
    default:
      throw new Error(`le serveur de calendriers a répondu HTTP ${response.status}`);
  }
}

export async function createCalDavRemote(credentials: CalDavCredentials, signal?: AbortSignal): Promise<CalendarRemote> {
  const headers = davAuthHeaders(credentials);

  const guardedFetch: typeof fetch = async (input, init) => {
    const signals = [signal, init?.signal].filter((s): s is AbortSignal => Boolean(s));
    const response = await fetch(input, { ...init, signal: signals.length ? AbortSignal.any(signals) : undefined });
    if (response.status === 401) throw new CalendarAuthError();
    return response;
  };

  let account;
  try {
    account = await createAccount({
      account: {
        serverUrl: credentials.serverUrl,
        accountType: "caldav",
        ...("accessToken" in credentials ? {} : { credentials: { username: credentials.username, password: credentials.password } }),
      },
      headers,
      fetch: guardedFetch,
    });
  } catch (error) {
    if (error instanceof CalendarAuthError) throw error;
    // tsdav signale un refus d'identifiants par un message, pas toujours par un 401 visible ici.
    if (error instanceof Error && /invalid credentials|unauthori[sz]ed/i.test(error.message)) throw new CalendarAuthError();
    throw new Error(`serveur de calendriers injoignable ou incompatible (${error instanceof Error ? error.message : "erreur inconnue"})`);
  }

  const absolute = (href: string, base: string) => new URL(href, base.endsWith("/") ? base : `${base}/`).href;

  return {
    async listCalendars(): Promise<RemoteCalendarInfo[]> {
      const calendars = await fetchCalendars({ account, headers, fetch: guardedFetch });
      return calendars
        .filter((c) => !c.components?.length || c.components.includes("VEVENT"))
        .map((c) => ({
          url: c.url.endsWith("/") ? c.url : `${c.url}/`,
          displayName: (typeof c.displayName === "string" ? c.displayName : davText(c.displayName)) || "Calendrier",
          color: typeof c.calendarColor === "string" ? c.calendarColor : davText(c.calendarColor),
          ctag: c.ctag ?? null,
        }));
    },

    async listObjects(calendarUrl: string): Promise<RemoteObjectRef[]> {
      const responses = await calendarQuery({
        url: calendarUrl,
        props: { "d:getetag": {} },
        filters: EVENTS_ONLY,
        depth: "1",
        headers,
        fetch: guardedFetch,
      });
      return responses
        .filter((r) => r.href && (r.status === undefined || r.status < 400))
        .map((r) => ({ href: absolute(r.href!, calendarUrl), etag: davText(r.props?.getetag) }))
        .filter((r) => r.href !== absolute("", calendarUrl));
    },

    async fetchObjects(calendarUrl: string, hrefs: string[]): Promise<RemoteObject[]> {
      if (!hrefs.length) return [];
      const responses = await calendarMultiGet({
        url: calendarUrl,
        props: { "d:getetag": {}, "c:calendar-data": {} },
        objectUrls: hrefs.map((h) => new URL(h).pathname),
        depth: "1",
        headers,
        fetch: guardedFetch,
      });
      const out: RemoteObject[] = [];
      for (const r of responses) {
        const ics = davText(r.props?.calendarData);
        if (!r.href || !ics || (r.status !== undefined && r.status >= 400)) continue;
        out.push({ href: absolute(r.href, calendarUrl), etag: davText(r.props?.getetag), ics });
      }
      return out;
    },

    async createObject(_calendarUrl: string, href: string, ics: string): Promise<WriteResult> {
      return writeResult(
        await createObject({
          url: href,
          data: ics,
          headers: { ...headers, "content-type": ICS_TYPE, "If-None-Match": "*" },
          fetch: guardedFetch,
        }),
      );
    },

    async updateObject(href: string, ics: string, etag: string | null): Promise<WriteResult> {
      return writeResult(
        await updateObject({
          url: href,
          data: ics,
          etag: etag ?? undefined,
          headers: { ...headers, "content-type": ICS_TYPE },
          fetch: guardedFetch,
        }),
      );
    },

    async deleteObject(href: string, etag: string | null): Promise<WriteResult> {
      return writeResult(await deleteObject({ url: href, etag: etag ?? undefined, headers, fetch: guardedFetch }));
    },
  };
}
