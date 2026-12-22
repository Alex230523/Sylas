import { createHash } from "node:crypto";
import ICAL from "ical.js";
import { TIME_ZONE, addDays, localDate, localTime, startOfLocalDay, zonedParts, zonedTimeToInstant } from "../../lib/time";

/**
 * Lecture et écriture des objets iCalendar (RFC 5545) avec ical.js.
 *
 * Un « objet » CalDAV = une ressource .ics = un UID : l'événement principal
 * et ses exceptions (occurrences déplacées, annulées) d'une série.
 *
 * Conversions d'heure : une heure avec TZID (« Europe/Brussels ») est
 * convertie par l'API Intl (règles officielles), une heure flottante est lue
 * à Bruxelles, une heure en Z est en UTC. Un TZID inconnu d'Intl (ex. nom
 * Windows d'une invitation Outlook) est lu à Bruxelles : limite documentée
 * dans docs/cahier-des-charges/agenda.md.
 *
 * Écriture : SYLAS ne touche que les champs qu'il gère (titre, lieu, notes,
 * début, fin) et rend le reste de l'objet intact (alarmes, invités…).
 */
export type EventFields = {
  summary: string;
  description: string | null;
  location: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
};

export type ParsedEvent = EventFields & {
  uid: string;
  status: "confirmed" | "tentative" | "cancelled";
  recurring: boolean;
};

export type Occurrence = { start: Date; end: Date; allDay: boolean; title: string | null };

export const PRODID = "-//SYLAS//Agenda//FR";

const BRUSSELS_VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:Europe/Brussels",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "TZNAME:CEST",
  "DTSTART:19700329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "TZNAME:CET",
  "DTSTART:19701025T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
].join("\r\n");

const ianaCache = new Map<string, boolean>();
function isIanaZone(tzid: string): boolean {
  let ok = ianaCache.get(tzid);
  if (ok === undefined) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tzid });
      ok = true;
    } catch {
      ok = false;
    }
    ianaCache.set(tzid, ok);
  }
  return ok;
}

function pad(n: number, size = 2): string {
  return String(n).padStart(size, "0");
}

/** Date locale (AAAA-MM-JJ) d'une valeur DATE ou DATE-TIME, telle qu'écrite. */
function wallDate(t: ICAL.Time): string {
  return `${pad(t.year, 4)}-${pad(t.month)}-${pad(t.day)}`;
}

/** Instant d'une heure iCalendar, selon son fuseau (voir l'en-tête du fichier). */
export function timeToInstant(t: ICAL.Time, tzid: string | null | undefined): Date {
  if (t.isDate) return startOfLocalDay(wallDate(t));
  if (t.zone?.tzid === "UTC") return new Date(Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second));
  const zone = tzid && isIanaZone(tzid) ? tzid : TIME_ZONE;
  return zonedTimeToInstant(wallDate(t), `${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}`, zone);
}

function tzidOf(component: ICAL.Component, property: "dtstart" | "dtend"): string | null {
  const value = component.getFirstProperty(property)?.getParameter("tzid");
  return typeof value === "string" ? value : null;
}

function parseCalendar(ics: string): ICAL.Component {
  const component = new ICAL.Component(ICAL.parse(ics));
  if (component.name !== "vcalendar") throw new Error("objet iCalendar invalide (VCALENDAR attendu)");
  return component;
}

function masterOf(calendar: ICAL.Component): { master: ICAL.Component; exceptions: ICAL.Component[] } {
  const vevents = calendar.getAllSubcomponents("vevent");
  const master = vevents.find((v) => !v.hasProperty("recurrence-id")) ?? vevents[0];
  if (!master) throw new Error("objet iCalendar sans VEVENT");
  return { master, exceptions: vevents.filter((v) => v !== master && v.hasProperty("recurrence-id")) };
}

function text(component: ICAL.Component, name: string): string | null {
  const value = component.getFirstPropertyValue(name);
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === "" ? null : s;
}

function statusOf(component: ICAL.Component): ParsedEvent["status"] {
  const s = String(component.getFirstPropertyValue("status") ?? "").toUpperCase();
  return s === "CANCELLED" ? "cancelled" : s === "TENTATIVE" ? "tentative" : "confirmed";
}

/** Début, fin et « journée entière » d'un VEVENT (fin absente : 1 jour ou 0 minute, selon la RFC). */
function spanOf(component: ICAL.Component, event: ICAL.Event): { start: Date; end: Date; allDay: boolean } {
  const startTime = event.startDate;
  const allDay = startTime.isDate;
  const start = timeToInstant(startTime, tzidOf(component, "dtstart"));
  let end: Date;
  if (component.hasProperty("dtend") || component.hasProperty("duration")) {
    const endTime = event.endDate;
    end = timeToInstant(endTime, component.hasProperty("dtend") ? tzidOf(component, "dtend") : tzidOf(component, "dtstart"));
  } else {
    end = allDay ? startOfLocalDay(addDays(wallDate(startTime), 1)) : start;
  }
  return { start, end: end < start ? start : end, allDay };
}

/** Champs de l'événement principal d'un objet. */
export function parseEventObject(ics: string): ParsedEvent {
  const { master } = masterOf(parseCalendar(ics));
  const event = new ICAL.Event(master);
  const uid = text(master, "uid");
  if (!uid) throw new Error("VEVENT sans UID");
  return {
    uid,
    summary: text(master, "summary") ?? "(sans titre)",
    description: text(master, "description"),
    location: text(master, "location"),
    ...spanOf(master, event),
    status: statusOf(master),
    recurring: event.isRecurring(),
  };
}

/**
 * Adresses des invités et de l'organisateur d'un événement (ATTENDEE,
 * ORGANIZER « mailto: »), en minuscules : le CRM y reconnaît des personnes.
 */
export function eventParticipantEmails(ics: string): string[] {
  const { master } = masterOf(parseCalendar(ics));
  const emails = new Set<string>();
  for (const property of [...master.getAllProperties("attendee"), ...master.getAllProperties("organizer")]) {
    const value = String(property.getFirstValue() ?? "");
    const match = /^mailto:(.+)$/i.exec(value.trim());
    if (match && match[1]!.includes("@")) emails.add(match[1]!.trim().toLowerCase());
  }
  return [...emails];
}

/** Réponse d'un invité telle que le fournisseur l'a écrite (PARTSTAT), sans rien en déduire d'autre. */
export type AttendeeReply = "invited" | "accepted" | "declined" | "tentative" | "no_reply";
const PARTSTAT: Record<string, AttendeeReply> = {
  ACCEPTED: "accepted",
  DECLINED: "declined",
  TENTATIVE: "tentative",
  "NEEDS-ACTION": "no_reply",
};

/**
 * Les invités d'un événement avec leur réponse (Communication V7, C8). L'organisateur qui n'est pas aussi un
 * ATTENDEE compte comme simple invité : on ne lui invente pas d'acceptation.
 */
export function eventAttendees(ics: string): { email: string; reply: AttendeeReply }[] {
  const { master } = masterOf(parseCalendar(ics));
  const byEmail = new Map<string, AttendeeReply>();
  for (const property of master.getAllProperties("attendee")) {
    const match = /^mailto:(.+)$/i.exec(String(property.getFirstValue() ?? "").trim());
    if (!match || !match[1]!.includes("@")) continue;
    const partstat = String(property.getParameter("partstat") ?? "").toUpperCase();
    byEmail.set(match[1]!.trim().toLowerCase(), PARTSTAT[partstat] ?? "invited");
  }
  for (const property of master.getAllProperties("organizer")) {
    const match = /^mailto:(.+)$/i.exec(String(property.getFirstValue() ?? "").trim());
    if (match && match[1]!.includes("@") && !byEmail.has(match[1]!.trim().toLowerCase()))
      byEmail.set(match[1]!.trim().toLowerCase(), "invited");
  }
  return [...byEmail].map(([email, reply]) => ({ email, reply }));
}

/**
 * Les rappels d'un événement (VALARM à déclenchement relatif au début), en minutes avant, du plus
 * tôt au plus tard (plan unique 19). Un rappel à une date fixe ou après le début est ignoré.
 */
export function eventReminderMinutes(ics: string): number[] {
  const { master } = masterOf(parseCalendar(ics));
  const minutes = new Set<number>();
  for (const alarm of master.getAllSubcomponents("valarm")) {
    const trigger = alarm.getFirstProperty("trigger");
    const value = trigger?.getFirstValue();
    if (!(value instanceof ICAL.Duration)) continue;
    if (String(trigger?.getParameter("related") ?? "START").toUpperCase() !== "START") continue;
    const seconds = value.toSeconds();
    if (seconds <= 0) minutes.add(Math.round(-seconds / 60));
  }
  return [...minutes].sort((a, b) => b - a);
}

/** Garde-fou contre une règle de répétition sans fin très dense (ex. toutes les minutes). */
const MAX_ITERATIONS = 20_000;

/**
 * Occurrences d'un objet entre deux instants (exceptions et dates exclues
 * appliquées). Un événement simple donne toujours son unique occurrence.
 */
export function expandOccurrences(ics: string, windowStart: Date, windowEnd: Date): Occurrence[] {
  const { master, exceptions } = masterOf(parseCalendar(ics));
  const event = new ICAL.Event(master);
  const masterTitle = text(master, "summary");
  if (!event.isRecurring()) {
    const span = spanOf(master, event);
    return [{ ...span, title: null }];
  }
  for (const exception of exceptions) event.relateException(exception);
  const out: Occurrence[] = [];
  const iterator = event.iterator();
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const next = iterator.next();
    if (!next) break;
    const details = event.getOccurrenceDetails(next);
    const item = details.item.component;
    if (statusOf(item) === "cancelled" && item !== master) continue;
    const allDay = details.startDate.isDate;
    const start = timeToInstant(details.startDate, tzidOf(item, "dtstart"));
    if (timeToInstant(next, tzidOf(master, "dtstart")) > windowEnd && start > windowEnd) break;
    const endTz = item.hasProperty("dtend") ? tzidOf(item, "dtend") : tzidOf(item, "dtstart");
    let end = timeToInstant(details.endDate, endTz);
    if (end < start) end = start;
    if (end < windowStart || start > windowEnd) continue;
    const title = text(item, "summary");
    out.push({ start, end, allDay, title: title && title !== masterTitle ? title : null });
  }
  return out;
}

function brusselsTime(instant: Date): ICAL.Time {
  const p = zonedParts(instant);
  return ICAL.Time.fromData({ year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute, second: p.second, isDate: false });
}

function dateValue(date: string): ICAL.Time {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return ICAL.Time.fromData({ year: y, month: m, day: d, isDate: true });
}

function utcStamp(now: Date): ICAL.Time {
  return ICAL.Time.fromData(
    {
      year: now.getUTCFullYear(),
      month: now.getUTCMonth() + 1,
      day: now.getUTCDate(),
      hour: now.getUTCHours(),
      minute: now.getUTCMinutes(),
      second: now.getUTCSeconds(),
      isDate: false,
    },
    ICAL.Timezone.utcTimezone,
  );
}

function setText(component: ICAL.Component, name: string, value: string | null) {
  component.removeAllProperties(name);
  if (value && value.trim() !== "") component.addPropertyWithValue(name, value.trim());
}

/** Écrit début et fin : DATE pour une journée entière, sinon heure de Bruxelles avec TZID. */
function setSpan(calendar: ICAL.Component, vevent: ICAL.Component, fields: Pick<EventFields, "start" | "end" | "allDay">) {
  vevent.removeAllProperties("dtstart");
  vevent.removeAllProperties("dtend");
  vevent.removeAllProperties("duration");
  if (fields.allDay) {
    const first = localDate(fields.start);
    // DTEND d'une journée entière = lendemain du dernier jour (fin exclusive, RFC 5545).
    let last = localDate(fields.end);
    if (last <= first) last = addDays(first, 1);
    else if (localTime(fields.end) !== "00:00") last = addDays(last, 1);
    vevent.addPropertyWithValue("dtstart", dateValue(first));
    vevent.addPropertyWithValue("dtend", dateValue(last));
    return;
  }
  for (const [name, instant] of [
    ["dtstart", fields.start],
    ["dtend", fields.end < fields.start ? fields.start : fields.end],
  ] as const) {
    const property = vevent.addPropertyWithValue(name, brusselsTime(instant));
    property.setParameter("tzid", TIME_ZONE);
  }
  const hasZone = calendar.getAllSubcomponents("vtimezone").some((z) => z.getFirstPropertyValue("tzid") === TIME_ZONE);
  if (!hasZone) calendar.addSubcomponent(new ICAL.Component(ICAL.parse(BRUSSELS_VTIMEZONE)));
}

function touch(vevent: ICAL.Component, now: Date, bumpSequence: boolean) {
  for (const name of ["dtstamp", "last-modified"]) {
    vevent.removeAllProperties(name);
    vevent.addPropertyWithValue(name, utcStamp(now));
  }
  if (bumpSequence) {
    const sequence = Number(vevent.getFirstPropertyValue("sequence") ?? 0);
    vevent.removeAllProperties("sequence");
    vevent.addPropertyWithValue("sequence", Number.isFinite(sequence) ? sequence + 1 : 1);
  }
}

/** Nouvel objet iCalendar pour un événement créé dans SYLAS. */
export function buildEventObject(uid: string, fields: EventFields, now = new Date()): string {
  const calendar = new ICAL.Component(["vcalendar", [], []]);
  calendar.addPropertyWithValue("version", "2.0");
  calendar.addPropertyWithValue("prodid", PRODID);
  calendar.addPropertyWithValue("calscale", "GREGORIAN");
  const vevent = new ICAL.Component("vevent");
  vevent.addPropertyWithValue("uid", uid);
  vevent.addPropertyWithValue("created", utcStamp(now));
  touch(vevent, now, false);
  vevent.addPropertyWithValue("sequence", 0);
  setSpan(calendar, vevent, fields);
  setText(vevent, "summary", fields.summary);
  setText(vevent, "location", fields.location);
  setText(vevent, "description", fields.description);
  calendar.addSubcomponent(vevent);
  return calendar.toString();
}

/**
 * Modifie l'événement principal d'un objet existant. Pour une série
 * récurrente, début et fin ne sont PAS modifiables depuis SYLAS (les
 * exceptions dépendent des dates d'origine) : seuls titre, lieu et notes le sont.
 */
export function patchEventObject(ics: string, fields: Partial<EventFields>, now = new Date()): string {
  const calendar = parseCalendar(ics);
  const { master } = masterOf(calendar);
  const recurring = new ICAL.Event(master).isRecurring();
  if (fields.summary !== undefined) setText(master, "summary", fields.summary);
  if (fields.location !== undefined) setText(master, "location", fields.location);
  if (fields.description !== undefined) setText(master, "description", fields.description);
  if (!recurring && fields.start && fields.end && fields.allDay !== undefined) {
    setSpan(calendar, master, { start: fields.start, end: fields.end, allDay: fields.allDay });
  }
  touch(master, now, true);
  return calendar.toString();
}

/** Empreinte des champs gérés par SYLAS : deux objets « disent la même chose » s'ils ont la même. */
export function eventFingerprint(ics: string): string {
  const e = parseEventObject(ics);
  return JSON.stringify([e.summary, e.description ?? "", e.location ?? "", e.start.toISOString(), e.end.toISOString(), e.allDay]);
}

/** Empreinte d'un texte (sert d'ETag aux abonnements .ics, qui n'en fournissent pas par objet). */
export function contentHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

/**
 * Découpe un flux .ics (abonnement Parasport Manager) en objets, un par UID,
 * chacun avec les fuseaux du flux. L'ordre des VEVENT ne change pas l'empreinte.
 */
export function splitFeed(ics: string): { uid: string; ics: string; etag: string }[] {
  const calendar = parseCalendar(ics);
  const zones = calendar.getAllSubcomponents("vtimezone");
  const byUid = new Map<string, ICAL.Component[]>();
  for (const vevent of calendar.getAllSubcomponents("vevent")) {
    const uid = text(vevent, "uid");
    if (!uid) continue;
    byUid.set(uid, [...(byUid.get(uid) ?? []), vevent]);
  }
  return [...byUid.entries()].map(([uid, vevents]) => {
    const object = new ICAL.Component(["vcalendar", [], []]);
    object.addPropertyWithValue("version", "2.0");
    object.addPropertyWithValue("prodid", String(calendar.getFirstPropertyValue("prodid") ?? PRODID));
    for (const zone of zones) object.addSubcomponent(new ICAL.Component(zone.toJSON()));
    for (const vevent of vevents) object.addSubcomponent(new ICAL.Component(vevent.toJSON()));
    const serialized = object.toString();
    // DTSTAMP change à chaque génération du flux chez certaines sources : il ne compte pas comme une modification.
    return { uid, ics: serialized, etag: contentHash(serialized.replace(/^DTSTAMP[:;].*$/gim, "")) };
  });
}

/** Vérifie qu'un texte est un objet iCalendar lisible (avant de l'accepter d'une source). */
export function isValidEventObject(ics: string): boolean {
  try {
    parseEventObject(ics);
    return true;
  } catch {
    return false;
  }
}

/** Ce qu'on retire d'une série : une seule date, ou cette date et les suivantes. */
export type SeriesCut = "this" | "following";

/**
 * Retire une date d'une série (EXDATE), ou arrête la série avant cette date
 * (UNTIL), en gardant le reste de l'objet intact. `occurrenceStart` est le
 * début de l'occurrence tel que SYLAS l'a calculé (une date déplacée compte
 * par son nouveau début). Rend `null` quand il ne resterait rien : couper à
 * partir de la première date, c'est supprimer la série.
 */
export function cutSeries(ics: string, occurrenceStart: Date, cut: SeriesCut, now = new Date()): string | null {
  const calendar = parseCalendar(ics);
  const { master, exceptions } = masterOf(calendar);
  const event = new ICAL.Event(master);
  if (!event.isRecurring()) throw new Error("événement non répété");
  for (const exception of exceptions) event.relateException(exception);
  const masterTz = tzidOf(master, "dtstart");
  const iterator = event.iterator();
  let found: ICAL.Time | null = null;
  let first: ICAL.Time | null = null;
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const next = iterator.next();
    if (!next) break;
    first ??= next.clone();
    const details = event.getOccurrenceDetails(next);
    const start = timeToInstant(details.startDate, tzidOf(details.item.component, "dtstart"));
    const recurrence = timeToInstant(next, masterTz);
    if (start.getTime() === occurrenceStart.getTime() || recurrence.getTime() === occurrenceStart.getTime()) {
      found = next.clone();
      break;
    }
    if (start > occurrenceStart && recurrence > occurrenceStart) break;
  }
  if (!found) throw new Error("cette date ne fait pas partie de la série");
  const cutAt = timeToInstant(found, masterTz);
  // Les exceptions (dates déplacées ou modifiées) qui tombent dans la partie retirée partent avec elle.
  for (const exception of exceptions) {
    const rid = exception.getFirstPropertyValue("recurrence-id") as ICAL.Time | null;
    if (!rid) continue;
    const at = timeToInstant(rid, tzidOf(exception, "dtstart") ?? masterTz).getTime();
    if (cut === "this" ? at === cutAt.getTime() : at >= cutAt.getTime()) calendar.removeSubcomponent(exception);
  }
  if (cut === "this") {
    const property = master.addPropertyWithValue("exdate", found);
    if (!found.isDate && masterTz && found.zone?.tzid !== "UTC") property.setParameter("tzid", masterTz);
  } else {
    if (first && timeToInstant(first, masterTz).getTime() >= cutAt.getTime()) return null;
    const rrule = master.getFirstProperty("rrule");
    if (rrule) {
      const recur = rrule.getFirstValue() as ICAL.Recur;
      // UNTIL est inclusif : la veille pour une journée entière, une seconde avant sinon (en UTC, comme le veut la RFC).
      if (found.isDate) {
        const day = addDays(wallDate(found), -1);
        recur.until = dateValue(day);
      } else {
        const before = new Date(cutAt.getTime() - 1000);
        recur.until = utcStamp(before);
      }
      recur.count = null as unknown as number;
      rrule.setValue(recur);
    }
    // Des dates ajoutées à la main (RDATE) après la coupure partent aussi.
    for (const rdate of master.getAllProperties("rdate")) {
      const kept = rdate.getValues().filter((v) => !(v instanceof ICAL.Time) || timeToInstant(v, masterTz) < cutAt);
      if (kept.length === 0) master.removeProperty(rdate);
      else rdate.setValues(kept);
    }
  }
  touch(master, now, true);
  return calendar.toString();
}
