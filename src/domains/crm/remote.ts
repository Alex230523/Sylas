/**
 * Ce que le CRM attend d'un serveur de contacts (le « port »), sur le modèle
 * de l'agenda (src/domains/calendar/remote.ts).
 *
 * Le module ne connaît ni HTTP ni CardDAV : il parle à cette interface.
 * L'adaptateur iCloud (src/connectors/carddav/remote.ts, bibliothèque tsdav)
 * la met en œuvre pour de vrai ; les tests utilisent un faux serveur en
 * mémoire (tests/support/fake-contacts.ts) et un vrai serveur CardDAV libre
 * (Radicale) pour l'adaptateur.
 *
 * Les écritures sont CONDITIONNELLES (ETag) : une fiche modifiée sur l'iPhone
 * depuis la version connue n'est jamais écrasée (ADR 0023).
 */
export type RemoteAddressBookInfo = {
  /** Adresse absolue de la collection, terminée par « / ». */
  url: string;
  displayName: string;
  /** Version de la collection (getctag) : inchangée = aucune fiche n'a changé. */
  ctag: string | null;
};

export type RemoteCardRef = { href: string; etag: string | null };
export type RemoteCard = RemoteCardRef & { vcard: string };

export type CardWriteResult =
  | { status: "ok"; etag: string | null }
  /** Précondition refusée (HTTP 412) : la fiche a changé, ou existe déjà pour une création. */
  | { status: "conflict" }
  /** La fiche n'existe plus (HTTP 404 ou 410). */
  | { status: "missing" }
  /** Écriture interdite (HTTP 403) : carnet en lecture seule. */
  | { status: "forbidden" };

export interface ContactsRemote {
  listAddressBooks(): Promise<RemoteAddressBookInfo[]>;
  /** Adresse et ETag de toutes les fiches d'un carnet. */
  listCards(addressBookUrl: string): Promise<RemoteCardRef[]>;
  /** Contenu de quelques fiches (addressbook-multiget). Une fiche disparue est simplement absente. */
  fetchCards(addressBookUrl: string, hrefs: string[]): Promise<RemoteCard[]>;
  createCard(addressBookUrl: string, href: string, vcard: string): Promise<CardWriteResult>;
  updateCard(href: string, vcard: string, etag: string | null): Promise<CardWriteResult>;
  deleteCard(href: string, etag: string | null): Promise<CardWriteResult>;
}

/** Le serveur refuse les identifiants (HTTP 401) : le connecteur passe « à réautoriser ». */
export class ContactsAuthError extends Error {
  constructor(message = "identifiants refusés par le serveur de contacts") {
    super(message);
    this.name = "ContactsAuthError";
  }
}
