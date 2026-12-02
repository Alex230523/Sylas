import {
  addressBookMultiGet,
  createAccount,
  createObject,
  deleteObject,
  fetchAddressBooks,
  getBasicAuthHeaders,
  propfind,
  updateObject,
} from "tsdav";
import {
  ContactsAuthError,
  type CardWriteResult,
  type ContactsRemote,
  type RemoteAddressBookInfo,
  type RemoteCard,
  type RemoteCardRef,
} from "../../domains/crm/remote";

/**
 * Adaptateur CardDAV (RFC 6352) du CRM, avec la bibliothèque tsdav, sur le
 * modèle de l'adaptateur CalDAV de l'agenda (src/connectors/caldav/remote.ts).
 *
 * Testé contre iCloud (https://contacts.icloud.com, identifiant Apple + mot
 * de passe d'application) et Radicale (tests/integration/carddav.integration.ts).
 *
 * La liste des fiches passe par un PROPFIND de profondeur 1 (ETag de chaque
 * fiche), compris de tous les serveurs ; leur contenu par addressbook-multiget.
 * Les secrets ne sortent jamais d'ici : ni journal, ni message d'erreur.
 */
export type CardDavCredentials = { serverUrl: string; username: string; password: string };

const VCARD_TYPE = "text/vcard; charset=utf-8";

function davText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const v = value as { _text?: unknown; _cdata?: unknown };
    if (typeof v._cdata === "string") return v._cdata;
    if (typeof v._text === "string") return v._text;
  }
  return null;
}

function writeResult(response: Response): CardWriteResult {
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
      throw new Error(`le serveur de contacts a répondu HTTP ${response.status}`);
  }
}

export async function createCardDavRemote(credentials: CardDavCredentials, signal?: AbortSignal): Promise<ContactsRemote> {
  const headers = getBasicAuthHeaders({ username: credentials.username, password: credentials.password });

  const guardedFetch: typeof fetch = async (input, init) => {
    const signals = [signal, init?.signal].filter((s): s is AbortSignal => Boolean(s));
    const response = await fetch(input, { ...init, signal: signals.length ? AbortSignal.any(signals) : undefined });
    if (response.status === 401) throw new ContactsAuthError();
    return response;
  };

  let account;
  try {
    account = await createAccount({
      account: {
        serverUrl: credentials.serverUrl,
        accountType: "carddav",
        credentials: { username: credentials.username, password: credentials.password },
      },
      headers,
      fetch: guardedFetch,
    });
  } catch (error) {
    if (error instanceof ContactsAuthError) throw error;
    if (error instanceof Error && /invalid credentials|unauthori[sz]ed/i.test(error.message)) throw new ContactsAuthError();
    throw new Error(`serveur de contacts injoignable ou incompatible (${error instanceof Error ? error.message : "erreur inconnue"})`);
  }

  const slash = (url: string) => (url.endsWith("/") ? url : `${url}/`);
  const absolute = (href: string, base: string) => new URL(href, slash(base)).href;

  return {
    async listAddressBooks(): Promise<RemoteAddressBookInfo[]> {
      const books = await fetchAddressBooks({ account, headers, fetch: guardedFetch });
      return books.map((b) => ({
        url: slash(b.url),
        displayName: (typeof b.displayName === "string" ? b.displayName : davText(b.displayName)) || "Contacts",
        ctag: b.ctag ?? null,
      }));
    },

    async listCards(addressBookUrl: string): Promise<RemoteCardRef[]> {
      const responses = await propfind({
        url: addressBookUrl,
        props: { "d:getetag": {}, "d:getcontenttype": {}, "d:resourcetype": {} },
        depth: "1",
        headers,
        fetch: guardedFetch,
      });
      return responses
        .filter((r) => r.href && (r.status === undefined || r.status < 400))
        .filter((r) => {
          const type = davText(r.props?.getcontenttype) ?? "";
          const collection = Object.keys((r.props?.resourcetype as Record<string, unknown> | undefined) ?? {}).includes("collection");
          return !collection && (/vcard/i.test(type) || /\.vcf$/i.test(r.href!));
        })
        .map((r) => ({ href: absolute(r.href!, addressBookUrl), etag: davText(r.props?.getetag) }))
        .filter((r) => r.href !== slash(addressBookUrl));
    },

    async fetchCards(addressBookUrl: string, hrefs: string[]): Promise<RemoteCard[]> {
      if (!hrefs.length) return [];
      const responses = await addressBookMultiGet({
        url: addressBookUrl,
        props: { "d:getetag": {}, "card:address-data": {} },
        objectUrls: hrefs.map((h) => new URL(h).pathname),
        depth: "1",
        headers,
        fetch: guardedFetch,
      });
      const out: RemoteCard[] = [];
      for (const r of responses) {
        const vcard = davText(r.props?.addressData);
        if (!r.href || !vcard || (r.status !== undefined && r.status >= 400)) continue;
        out.push({ href: absolute(r.href, addressBookUrl), etag: davText(r.props?.getetag), vcard });
      }
      return out;
    },

    async createCard(_addressBookUrl: string, href: string, vcard: string): Promise<CardWriteResult> {
      return writeResult(
        await createObject({
          url: href,
          data: vcard,
          headers: { ...headers, "content-type": VCARD_TYPE, "If-None-Match": "*" },
          fetch: guardedFetch,
        }),
      );
    },

    async updateCard(href: string, vcard: string, etag: string | null): Promise<CardWriteResult> {
      return writeResult(
        await updateObject({
          url: href,
          data: vcard,
          etag: etag ?? undefined,
          headers: { ...headers, "content-type": VCARD_TYPE },
          fetch: guardedFetch,
        }),
      );
    },

    async deleteCard(href: string, etag: string | null): Promise<CardWriteResult> {
      return writeResult(await deleteObject({ url: href, etag: etag ?? undefined, headers, fetch: guardedFetch }));
    },
  };
}
