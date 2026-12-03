import type { CardWriteResult, ContactsRemote, RemoteAddressBookInfo, RemoteCard, RemoteCardRef } from "../../src/domains/crm/remote";
import { ContactsAuthError } from "../../src/domains/crm/remote";

/**
 * Faux serveur CardDAV en mémoire pour les tests du CRM (même principe que
 * tests/support/fake-calendar.ts) : ETag nouveau à chaque écriture, ctag qui
 * change, écritures conditionnelles (412), 404, 403 pour un carnet en lecture
 * seule. Les méthodes `*Directly` simulent ce qu'Alex fait sur son iPhone.
 */
type StoredCard = { etag: string; vcard: string };
type StoredBook = { info: RemoteAddressBookInfo; cards: Map<string, StoredCard>; readOnly: boolean };

export class FakeContactsServer implements ContactsRemote {
  private books = new Map<string, StoredBook>();
  private version = 0;
  readonly calls: string[] = [];
  failWrites: Error | null = null;
  loseNextResponse = false;
  omitEtags = false;
  rejectCredentials = false;

  constructor(readonly baseUrl = "https://contacts.example.test/123/carddavhome/") {}

  private nextEtag(): string {
    this.version++;
    return `"c${this.version}"`;
  }

  private bump(book: StoredBook) {
    book.info = { ...book.info, ctag: `ctag-${++this.version}` };
  }

  addBook(slug: string, displayName: string, options: { readOnly?: boolean } = {}): string {
    const url = `${this.baseUrl}${slug}/`;
    this.books.set(url, {
      info: { url, displayName, ctag: `ctag-${++this.version}` },
      cards: new Map(),
      readOnly: options.readOnly ?? false,
    });
    return url;
  }

  removeBook(url: string) {
    this.books.delete(url);
  }

  private bookOf(href: string): StoredBook | undefined {
    for (const [url, book] of this.books) if (href.startsWith(url)) return book;
    return undefined;
  }

  putDirectly(bookUrl: string, filename: string, vcard: string): string {
    const book = this.books.get(bookUrl)!;
    const href = `${bookUrl}${filename}`;
    book.cards.set(href, { etag: this.nextEtag(), vcard });
    this.bump(book);
    return href;
  }

  deleteDirectly(href: string) {
    const book = this.bookOf(href)!;
    book.cards.delete(href);
    this.bump(book);
  }

  card(href: string): StoredCard | undefined {
    return this.bookOf(href)?.cards.get(href);
  }

  cardsIn(bookUrl: string): [string, StoredCard][] {
    return [...(this.books.get(bookUrl)?.cards.entries() ?? [])];
  }

  private checkAuth() {
    if (this.rejectCredentials) throw new ContactsAuthError();
  }

  async listAddressBooks(): Promise<RemoteAddressBookInfo[]> {
    this.checkAuth();
    this.calls.push("books");
    return [...this.books.values()].map((b) => ({ ...b.info }));
  }

  async listCards(bookUrl: string): Promise<RemoteCardRef[]> {
    this.checkAuth();
    this.calls.push(`list ${bookUrl}`);
    return [...(this.books.get(bookUrl)?.cards.entries() ?? [])].map(([href, c]) => ({ href, etag: c.etag }));
  }

  async fetchCards(bookUrl: string, hrefs: string[]): Promise<RemoteCard[]> {
    this.checkAuth();
    this.calls.push(`fetch ${hrefs.length}`);
    const book = this.books.get(bookUrl);
    return hrefs.flatMap((href) => {
      const c = book?.cards.get(href);
      return c ? [{ href, etag: c.etag, vcard: c.vcard }] : [];
    });
  }

  private write(href: string, apply: (book: StoredBook) => CardWriteResult): CardWriteResult {
    this.checkAuth();
    if (this.failWrites) {
      const error = this.failWrites;
      this.failWrites = null;
      throw error;
    }
    const book = this.bookOf(href);
    if (!book) return { status: "missing" };
    if (book.readOnly) return { status: "forbidden" };
    const result = apply(book);
    if (result.status === "ok") this.bump(book);
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      throw new Error("connexion coupée avant la réponse");
    }
    return result.status === "ok" && this.omitEtags ? { status: "ok", etag: null } : result;
  }

  async createCard(_bookUrl: string, href: string, vcard: string): Promise<CardWriteResult> {
    this.calls.push(`create ${href}`);
    return this.write(href, (book) => {
      if (book.cards.has(href)) return { status: "conflict" };
      const etag = this.nextEtag();
      book.cards.set(href, { etag, vcard });
      return { status: "ok", etag };
    });
  }

  async updateCard(href: string, vcard: string, etag: string | null): Promise<CardWriteResult> {
    this.calls.push(`update ${href}`);
    return this.write(href, (book) => {
      const current = book.cards.get(href);
      if (!current) return { status: "missing" };
      if (etag && current.etag !== etag) return { status: "conflict" };
      const next = this.nextEtag();
      book.cards.set(href, { etag: next, vcard });
      return { status: "ok", etag: next };
    });
  }

  async deleteCard(href: string, etag: string | null): Promise<CardWriteResult> {
    this.calls.push(`delete ${href}`);
    return this.write(href, (book) => {
      const current = book.cards.get(href);
      if (!current) return { status: "missing" };
      if (etag && current.etag !== etag) return { status: "conflict" };
      book.cards.delete(href);
      return { status: "ok", etag: null };
    });
  }
}

/** Petite fiche vCard 3.0 de test, au format d'iCloud. */
export function sampleCard(options: {
  uid: string;
  given?: string;
  family?: string;
  org?: string;
  emails?: string[];
  birthday?: string;
  extra?: string[];
  group?: boolean;
}): string {
  const name = [options.given, options.family].filter(Boolean).join(" ") || options.org || "Sans nom";
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    "PRODID:-//Tests SYLAS//FR",
    `N:${options.family ?? ""};${options.given ?? ""};;;`,
    `FN:${name}`,
    ...(options.org ? [`ORG:${options.org};`] : []),
    ...(options.emails ?? []).map((e) => `EMAIL;type=INTERNET;type=WORK:${e}`),
    ...(options.birthday ? [`BDAY;VALUE=date:${options.birthday}`] : []),
    ...(options.group ? ["X-ADDRESSBOOKSERVER-KIND:group"] : []),
    ...(options.extra ?? []),
    `UID:${options.uid}`,
    "END:VCARD",
    "",
  ].join("\r\n");
}
