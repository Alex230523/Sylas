import type { CalendarRemote, RemoteCalendarInfo, RemoteObject, RemoteObjectRef, WriteResult } from "../../src/domains/calendar/remote";
import { CalendarAuthError } from "../../src/domains/calendar/remote";

/**
 * Faux serveur CalDAV en mémoire pour les tests du module Agenda.
 *
 * Il respecte ce qui compte pour la synchronisation : ETag nouveau à chaque
 * écriture, ctag de collection qui change, écritures conditionnelles
 * (If-Match → 412, If-None-Match → 412), 404 pour un objet absent, 403 pour
 * un calendrier en lecture seule. Les méthodes `*Directly` simulent ce
 * qu'Alex fait sur son iPhone, hors de SYLAS.
 */
type StoredObject = { etag: string; ics: string };
type StoredCalendar = { info: RemoteCalendarInfo; objects: Map<string, StoredObject>; readOnly: boolean };

export class FakeCalendarServer implements CalendarRemote {
  private calendars = new Map<string, StoredCalendar>();
  private version = 0;
  /** Journal des appels (« list », « create <href> »…) pour vérifier ce que SYLAS a fait. */
  readonly calls: string[] = [];
  /** Erreur à lever au prochain appel d'écriture (panne réseau simulée). */
  failWrites: Error | null = null;
  /** Le serveur « perd » sa réponse : l'écriture est faite mais une erreur réseau remonte. */
  loseNextResponse = false;
  /** Ne renvoie pas d'ETag après une écriture (comme iCloud parfois). */
  omitEtags = false;
  rejectCredentials = false;

  constructor(readonly baseUrl = "https://caldav.example.test/123/calendars/") {}

  private nextEtag(): string {
    this.version++;
    return `"v${this.version}"`;
  }

  private bump(calendar: StoredCalendar) {
    calendar.info = { ...calendar.info, ctag: `ctag-${++this.version}` };
  }

  addCalendar(slug: string, displayName: string, options: { color?: string; readOnly?: boolean } = {}): string {
    const url = `${this.baseUrl}${slug}/`;
    this.calendars.set(url, {
      info: { url, displayName, color: options.color ?? null, ctag: `ctag-${++this.version}` },
      objects: new Map(),
      readOnly: options.readOnly ?? false,
    });
    return url;
  }

  removeCalendar(url: string) {
    this.calendars.delete(url);
  }

  private calendarOf(href: string): StoredCalendar | undefined {
    for (const [url, calendar] of this.calendars) if (href.startsWith(url)) return calendar;
    return undefined;
  }

  /** Objet créé ou modifié sur l'iPhone (hors SYLAS). */
  putDirectly(calendarUrl: string, filename: string, ics: string): string {
    const calendar = this.calendars.get(calendarUrl)!;
    const href = `${calendarUrl}${filename}`;
    calendar.objects.set(href, { etag: this.nextEtag(), ics });
    this.bump(calendar);
    return href;
  }

  deleteDirectly(href: string) {
    const calendar = this.calendarOf(href)!;
    calendar.objects.delete(href);
    this.bump(calendar);
  }

  /** Tout ce que le serveur garde, tous calendriers confondus (pour vérifier ce qui est parti vers « Apple »). */
  *allObjects(): Generator<StoredObject> {
    for (const calendar of this.calendars.values()) yield* calendar.objects.values();
  }

  object(href: string): StoredObject | undefined {
    return this.calendarOf(href)?.objects.get(href);
  }

  private checkAuth() {
    if (this.rejectCredentials) throw new CalendarAuthError();
  }

  async listCalendars(): Promise<RemoteCalendarInfo[]> {
    this.checkAuth();
    this.calls.push("calendars");
    return [...this.calendars.values()].map((c) => ({ ...c.info }));
  }

  async listObjects(calendarUrl: string): Promise<RemoteObjectRef[]> {
    this.checkAuth();
    this.calls.push(`list ${calendarUrl}`);
    const calendar = this.calendars.get(calendarUrl);
    if (!calendar) return [];
    return [...calendar.objects.entries()].map(([href, o]) => ({ href, etag: o.etag }));
  }

  async fetchObjects(calendarUrl: string, hrefs: string[]): Promise<RemoteObject[]> {
    this.checkAuth();
    this.calls.push(`fetch ${hrefs.length}`);
    const calendar = this.calendars.get(calendarUrl);
    return hrefs.flatMap((href) => {
      const o = calendar?.objects.get(href);
      return o ? [{ href, etag: o.etag, ics: o.ics }] : [];
    });
  }

  private write(href: string, apply: (calendar: StoredCalendar) => WriteResult): WriteResult {
    this.checkAuth();
    if (this.failWrites) {
      const error = this.failWrites;
      this.failWrites = null;
      throw error;
    }
    const calendar = this.calendarOf(href);
    if (!calendar) return { status: "missing" };
    if (calendar.readOnly) return { status: "forbidden" };
    const result = apply(calendar);
    if (result.status === "ok") this.bump(calendar);
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      throw new Error("connexion coupée avant la réponse");
    }
    return result.status === "ok" && this.omitEtags ? { status: "ok", etag: null } : result;
  }

  async createObject(_calendarUrl: string, href: string, ics: string): Promise<WriteResult> {
    this.calls.push(`create ${href}`);
    return this.write(href, (calendar) => {
      if (calendar.objects.has(href)) return { status: "conflict" };
      const etag = this.nextEtag();
      calendar.objects.set(href, { etag, ics });
      return { status: "ok", etag };
    });
  }

  async updateObject(href: string, ics: string, etag: string | null): Promise<WriteResult> {
    this.calls.push(`update ${href}`);
    return this.write(href, (calendar) => {
      const current = calendar.objects.get(href);
      if (!current) return { status: "missing" };
      if (etag && current.etag !== etag) return { status: "conflict" };
      const next = this.nextEtag();
      calendar.objects.set(href, { etag: next, ics });
      return { status: "ok", etag: next };
    });
  }

  async deleteObject(href: string, etag: string | null): Promise<WriteResult> {
    this.calls.push(`delete ${href}`);
    return this.write(href, (calendar) => {
      const current = calendar.objects.get(href);
      if (!current) return { status: "missing" };
      if (etag && current.etag !== etag) return { status: "conflict" };
      calendar.objects.delete(href);
      return { status: "ok", etag: null };
    });
  }
}

/** Petit objet iCalendar de test (heure de Bruxelles, avec ou sans répétition). */
export function sampleEvent(options: {
  uid: string;
  summary: string;
  start: string;
  end: string;
  allDay?: boolean;
  rrule?: string;
  location?: string;
  status?: string;
  extra?: string[];
}): string {
  const span = options.allDay
    ? [`DTSTART;VALUE=DATE:${options.start}`, `DTEND;VALUE=DATE:${options.end}`]
    : [`DTSTART;TZID=Europe/Brussels:${options.start}`, `DTEND;TZID=Europe/Brussels:${options.end}`];
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tests SYLAS//FR",
    "BEGIN:VEVENT",
    `UID:${options.uid}`,
    "DTSTAMP:20261101T080000Z",
    ...span,
    ...(options.rrule ? [`RRULE:${options.rrule}`] : []),
    `SUMMARY:${options.summary}`,
    ...(options.location ? [`LOCATION:${options.location}`] : []),
    ...(options.status ? [`STATUS:${options.status}`] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Rappel",
    "TRIGGER:-PT15M",
    "END:VALARM",
    "END:VEVENT",
    ...(options.extra ?? []),
    "END:VCALENDAR",
  ].join("\r\n");
}
