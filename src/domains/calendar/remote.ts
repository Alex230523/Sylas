/**
 * Ce que le module Agenda attend d'un serveur de calendriers (le « port »).
 *
 * Le module ne connaît ni HTTP ni CalDAV : il parle à cette interface.
 * L'adaptateur iCloud (src/connectors/caldav/remote.ts, bibliothèque tsdav)
 * la met en œuvre pour de vrai ; les tests utilisent un faux serveur en
 * mémoire (tests/support/fake-calendar.ts) et un vrai serveur CalDAV libre
 * (Radicale) pour l'adaptateur.
 *
 * Les écritures sont CONDITIONNELLES (ETag) : `updateObject` et
 * `deleteObject` échouent en « conflict » si l'objet a changé chez le serveur
 * depuis la version connue ; `createObject` échoue en « conflict » si l'adresse
 * existe déjà. C'est ce qui empêche SYLAS d'écraser une modification faite
 * sur l'iPhone (ADR 0014).
 */
export type RemoteCalendarInfo = {
  /** Adresse absolue de la collection, terminée par « / ». */
  url: string;
  displayName: string;
  color: string | null;
  /** Version de la collection (getctag) : inchangée = aucun objet n'a changé. */
  ctag: string | null;
};

export type RemoteObjectRef = { href: string; etag: string | null };
export type RemoteObject = RemoteObjectRef & { ics: string };

export type WriteResult =
  | { status: "ok"; etag: string | null }
  /** Précondition refusée (HTTP 412) : l'objet a changé, ou existe déjà pour une création. */
  | { status: "conflict" }
  /** L'objet n'existe plus (HTTP 404 ou 410). */
  | { status: "missing" }
  /** Écriture interdite (HTTP 403) : calendrier en lecture seule. */
  | { status: "forbidden" };

export interface CalendarRemote {
  listCalendars(): Promise<RemoteCalendarInfo[]>;
  /** Adresse et ETag de tous les objets VEVENT d'une collection. */
  listObjects(calendarUrl: string): Promise<RemoteObjectRef[]>;
  /** Contenu de quelques objets (calendar-multiget). Un objet disparu est simplement absent. */
  fetchObjects(calendarUrl: string, hrefs: string[]): Promise<RemoteObject[]>;
  createObject(calendarUrl: string, href: string, ics: string): Promise<WriteResult>;
  updateObject(href: string, ics: string, etag: string | null): Promise<WriteResult>;
  deleteObject(href: string, etag: string | null): Promise<WriteResult>;
}

/** Le serveur refuse les identifiants (HTTP 401) : le connecteur passe « à réautoriser ». */
export class CalendarAuthError extends Error {
  constructor(message = "identifiants refusés par le serveur de calendriers") {
    super(message);
    this.name = "CalendarAuthError";
  }
}
