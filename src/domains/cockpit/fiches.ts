import { getAiSettings } from "../../ai/settings";
import { AppError } from "../../lib/errors";
import type { Queryable } from "../../lib/db";
import type { Fiche, FicheLink, FicheRef, FicheUnavailable } from "../../lib/fiche";
import { listLinks } from "../../lib/items/links";
import { isModuleEnabled } from "../../lib/modules/settings";
import { addDays, daysBetween, localDate, localTime } from "../../lib/time";
import { sameClock, zoneOfCountry } from "../../lib/time-zones";
import { meetingUrl } from "../../lib/today-feed";
import { eventPeople, personEvents } from "../calendar/event-links";
import { eventInvitation, getCalendarEvent } from "../calendar/events";
import { INTERACTION_KINDS, nextBirthday } from "../crm/format";
import { listInteractions } from "../crm/interactions";
import { getPerson } from "../crm/people";
import { listTickets } from "../halloffame/tickets";
import { getAwayPlan } from "../home/away";
import { getMailDetail } from "../mail/inbox";
import { listOpenParcels } from "../mail/parcels";
import { getTask, STATUS_LABELS } from "../tasks/tasks";
import { getTrip, listTrips, tripChecklist } from "../travel/trips";

/**
 * Les adaptateurs de lecture des fenêtres d'Aujourd'hui (plan unique 18) :
 * une fiche par sorte, relue à l'ouverture depuis son module, rien de
 * recopié. Un module coupé ferme sa fiche (403), un élément disparu la
 * dit introuvable (404). Aucune donnée de santé ici : les prises et la
 * séance restent composées depuis le fil (étape 20 du plan).
 */
const MODULE_OF: Record<FicheRef["kind"], string> = {
  evenement: "agenda",
  tache: "taches",
  mail: "mails",
  colis: "mails",
  anniversaire: "crm",
  voyage: "voyages",
};

const DAY = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const dayLabel = (day: string, today: string) => {
  if (day === today) return "Aujourd'hui";
  if (day === addDays(today, 1)) return "Demain";
  if (day === addDays(today, -1)) return "Hier";
  const text = DAY.format(new Date(`${day}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const DATE = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dateLabel = (day: string) => DATE.format(new Date(`${day}T12:00:00Z`));
const SHORT = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDay = (day: string) => SHORT.format(new Date(`${day}T12:00:00Z`));

/** « 10 minutes avant », « 1 h avant », « 1 jour avant ». */
export function reminderLabel(minutes: number): string {
  if (minutes === 0) return "à l'heure du début";
  if (minutes % 1440 === 0) return `${minutes / 1440} jour${minutes > 1440 ? "s" : ""} avant`;
  if (minutes % 60 === 0) return `${minutes / 60} h avant`;
  return `${minutes} minutes avant`;
}

/** « aujourd'hui », « hier », « il y a 12 jours ». */
const ago = (day: string, today: string) => {
  const n = daysBetween(day, today);
  return n <= 0 ? "aujourd'hui" : n === 1 ? "hier" : `il y a ${n} jours`;
};

/** Ce qu'une rangée de « Lié dans SYLAS » dit d'un élément relié (mail, note, document, personne). */
function linkedRow(kind: string, id: string, title: string): FicheLink | null {
  switch (kind) {
    case "mail":
      return { kind: "Mail", label: title, href: `/mails/${id}` };
    case "note":
      return { kind: "Note", label: title, href: `/notes/${id}` };
    case "document":
      return { kind: "Document", label: title, href: `/documents/${id}` };
    default:
      return null;
  }
}

export async function readFiche(db: Queryable, ref: FicheRef, today = localDate()): Promise<Fiche> {
  if (!(await isModuleEnabled(db, MODULE_OF[ref.kind]))) throw new AppError("FORBIDDEN", "ce module est coupé dans Réglages");
  const fiche = await READERS[ref.kind](db, ref, today);
  if (!fiche) throw new AppError("NOT_FOUND", "cet élément n'existe plus");
  return fiche;
}

const READERS: Record<FicheRef["kind"], (db: Queryable, ref: FicheRef, today: string) => Promise<Fiche | null>> = {
  async evenement(db, ref, today) {
    const event = await getCalendarEvent(db, ref.id);
    if (!event) return null;
    // Une date d'une série : ses heures à elle, lues dans les occurrences calculées.
    let [start, end] = [event.start, event.end];
    if (ref.occurrence) {
      const row = (
        await db.query<{ starts_at: Date; ends_at: Date }>(
          `SELECT starts_at, ends_at FROM calendar_occurrences WHERE event_item_id = $1 AND starts_at = $2::timestamptz`,
          [ref.id, ref.occurrence],
        )
      ).rows[0];
      if (!row) return null;
      [start, end] = [row.starts_at, row.ends_at];
    }
    const day = localDate(start);
    const visio = event.status === "cancelled" ? null : meetingUrl(event.location);
    const href = ref.occurrence ? `/agenda/evenements/${event.id}?occurrence=${ref.occurrence}` : `/agenda/evenements/${event.id}`;
    const when = event.allDay
      ? `${dayLabel(day, today)}, toute la journée`
      : `${dayLabel(day, today)}, ${localTime(start)} – ${localTime(end)}`;
    const week: FicheLink = { kind: "Agenda", label: `La semaine du ${dateLabel(day)}`, href: `/agenda?semaine=${day}` };

    // Un créneau de vacances se lit ici et se gère dans Vacances (Voyages) : aucune action de séjour d'Aujourd'hui.
    const vacation = event.contextId
      ? (await db.query(`SELECT 1 FROM contexts WHERE id = $1 AND (id = 'vacances' OR parent_id = 'vacances')`, [event.contextId])).rowCount
      : 0;
    if (vacation) {
      const trip = (await isModuleEnabled(db, "voyages"))
        ? (await listTrips(db, today)).find((t) => t.startsOn && t.endsOn && t.startsOn <= day && day <= t.endsOn)
        : undefined;
      return {
        tag: "Vacances",
        title: event.title,
        when,
        facts: [
          ...(event.location ? [{ label: "Lieu", value: event.location }] : []),
          ...(trip ? [{ label: "Séjour", value: trip.title }] : []),
          { label: "Calendrier", value: event.writable ? event.calendarName : `${event.calendarName} (lecture seule)` },
        ],
        links: [week],
        primary: { kind: "link", label: "Ouvrir dans Vacances", href: trip ? `/voyages/${trip.id}` : "/voyages" },
        secondary: null,
      };
    }

    const base: Fiche = {
      tag: event.status === "cancelled" ? "Annulé" : visio ? "Visio" : "Rendez-vous",
      title: event.title,
      when,
      facts: [
        ...(event.location && !visio ? [{ label: "Lieu", value: event.location }] : []),
        ...(event.contextLabel ? [{ label: "Casquette", value: event.contextLabel }] : []),
        { label: "Calendrier", value: event.writable ? event.calendarName : `${event.calendarName} (lecture seule)` },
        ...(event.recurring ? [{ label: "Répétition", value: "Rendez-vous récurrent" }] : []),
        ...(event.notes ? [{ label: "Notes", value: event.notes }] : []),
      ],
      links: [week],
      primary: { kind: "link", label: "Ouvrir le rendez-vous", href },
      secondary: null,
    };
    if (!visio) return base;

    // Visio (plan unique 19) : le lien, qui y sera, l'ordre du jour, le rappel ; et ce qui s'y rattache dans SYLAS.
    const [invitation, people, linked] = await Promise.all([
      eventInvitation(db, event.id),
      eventPeople(db, event.id),
      listLinks(db, event.id),
    ]);
    const known = people.filter((p) => p.how === "invité").length;
    const others = Math.max(0, (invitation?.invited.length ?? 0) - known);
    const names = people.map((p) => p.name);
    const host = new URL(visio).host;
    const unavailable: FicheUnavailable[] = [];
    const assistantOn = await isModuleEnabled(db, "assistant");
    const keyed = assistantOn && (await getAiSettings(db)).keySource !== null;
    if (!assistantOn) unavailable.push({ label: "Préparer avec SYLAS", reason: "l'assistant est coupé dans Réglages" });
    else if (!keyed) unavailable.push({ label: "Préparer avec SYLAS", reason: "pas encore de clé Claude (Réglages › IA)" });
    return {
      ...base,
      facts: [
        // Le lien vient d'une invitation (contenu externe) : seulement une adresse https entière, et son domaine écrit en clair.
        { label: "Lien", value: `${host} (${visio})` },
        ...(names.length || others
          ? [
              {
                label: "Avec",
                value: [names.join(", "), others ? `${others} autre${others > 1 ? "s" : ""} invité${others > 1 ? "s" : ""}` : ""]
                  .filter(Boolean)
                  .join(" + "),
              },
            ]
          : []),
        ...(event.notes
          ? [{ label: "Ordre du jour", value: event.notes.length > 400 ? `${event.notes.slice(0, 400)}…` : event.notes }]
          : []),
        ...(invitation?.reminders.length ? [{ label: "Rappel", value: invitation.reminders.map(reminderLabel).join(", ") }] : []),
        ...base.facts.filter((f) => f.label !== "Notes"),
      ],
      links: [
        ...linked
          .filter((l) => !l.item.archived)
          .map((l) => linkedRow(l.item.kind, l.item.id, l.item.title))
          .filter((l): l is FicheLink => l !== null),
        ...people.map((p): FicheLink => ({ kind: "Contact", label: p.name, href: `/contacts/${p.id}` })),
        week,
      ],
      primary: { kind: "link", label: "Rejoindre la visio", href: visio, external: true },
      // Préparer passe par l'Assistant : il lit le rendez-vous lui-même, et une conversation qui lit un contenu externe perd ses actions.
      secondary: keyed
        ? { kind: "link", label: "Préparer avec SYLAS", href: `/assistant?preparer=${encodeURIComponent(`evenement:${event.id}`)}` }
        : null,
      unavailable,
    };
  },

  async tache(db, ref, today) {
    const task = await getTask(db, ref.id, today);
    if (!task) return null;
    const open = task.status !== "done" && task.status !== "cancelled";
    const due = task.dueOn ?? task.plannedOn;
    return {
      tag: "Tâche",
      title: task.title,
      when: due ? `${dayLabel(due, today)}${task.dueTime ? `, ${task.dueTime}` : ""}` : "Sans date",
      facts: [
        { label: "État", value: STATUS_LABELS[task.status] },
        ...(task.estimateMinutes ? [{ label: "Durée prévue", value: `${task.estimateMinutes} min` }] : []),
        ...(task.contextLabel ? [{ label: "Casquette", value: task.contextLabel }] : []),
        ...(task.projectTitle ? [{ label: "Projet", value: task.projectTitle }] : []),
        ...(task.subtasksTotal ? [{ label: "Sous-tâches", value: `${task.subtasksOpen} sur ${task.subtasksTotal} à faire` }] : []),
        ...(task.waitingFor ? [{ label: "En attente de", value: task.waitingFor }] : []),
        ...(task.notes ? [{ label: "Notes", value: task.notes }] : []),
      ],
      links: [
        { kind: "Tâche", label: "Ouvrir la tâche", href: `/taches/${task.id}` },
        ...(task.parentTaskId && task.parentTitle
          ? [{ kind: "Tâche parente", label: task.parentTitle, fiche: `tache:${task.parentTaskId}` }]
          : []),
      ],
      primary: open
        ? {
            kind: "call",
            label: "Marquer faite",
            path: `/api/tasks/${task.id}`,
            method: "PATCH",
            body: { status: "done" },
            notice: "Tâche faite.",
          }
        : null,
      secondary: open ? { kind: "link", label: "En concentration", href: `/concentration?tache=${task.id}` } : null,
    };
  },

  async mail(db, ref, today) {
    const mail = await getMailDetail(db, ref.id);
    if (!mail) return null;
    const from = mail.from?.name || mail.from?.address || "Expéditeur inconnu";
    const received = localDate(mail.receivedAt);
    // Le résumé du tri d'abord (« Signer et renvoyer avant vendredi »), sinon l'aperçu du mail.
    const summary = mail.triageDetail.summary ?? mail.summary;
    return {
      tag: mail.triage.dueOn ? "Échéance" : "Mail",
      title: mail.subject || "(sans objet)",
      when: `${from} · reçu ${received === today ? "aujourd'hui" : `le ${dateLabel(received)}`} à ${localTime(mail.receivedAt)}`,
      facts: [
        ...(summary ? [{ label: "En résumé", value: summary }] : []),
        ...(mail.triage.dueOn ? [{ label: "Échéance", value: dayLabel(mail.triage.dueOn, today) }] : []),
        ...(mail.triageDetail.dueReason ? [{ label: "Pourquoi", value: mail.triageDetail.dueReason }] : []),
        ...(mail.attachments.length ? [{ label: "Pièces jointes", value: mail.attachments.map((a) => a.filename).join(", ") }] : []),
        ...(mail.contextLabel ? [{ label: "Casquette", value: mail.contextLabel }] : []),
        { label: "Compte", value: mail.accountLabel },
      ],
      links: [],
      primary: { kind: "link", label: "Ouvrir le mail", href: `/mails/${mail.itemId}` },
      secondary: mail.triage.needsReply ? { kind: "link", label: "Répondre", href: `/mails/${mail.itemId}#reponse` } : null,
    };
  },

  async colis(db, ref, today) {
    const parcel = (await listOpenParcels(db, today)).find((p) => p.itemId === ref.id);
    if (!parcel) return null;
    const STATUS = { ordered: "Commandé", shipped: "Expédié", delivered: "Livré", returned: "Retourné", cancelled: "Annulé" } as const;
    return {
      tag: "Colis",
      title: parcel.title,
      when: parcel.expectedOn ? `Attendu : ${dayLabel(parcel.expectedOn, today).toLowerCase()}` : STATUS[parcel.status],
      facts: [
        { label: "Commande", value: [parcel.merchant, parcel.orderNumber ?? ""].filter(Boolean).join(" · ") },
        { label: "État", value: STATUS[parcel.status] },
        ...(parcel.carrier ? [{ label: "Transporteur", value: parcel.carrier }] : []),
        ...(parcel.returnUntil ? [{ label: "Retour", value: `possible jusqu'au ${dateLabel(parcel.returnUntil)}` }] : []),
      ],
      links: [{ kind: "Mails", label: "Les commandes", href: "/mails?vue=commandes#colis" }],
      // Un colis sans suivi reste un colis : l'action renvoie alors à la liste des commandes.
      primary: parcel.trackingUrl
        ? { kind: "link", label: "Suivre le colis", href: parcel.trackingUrl, external: true }
        : { kind: "link", label: "Voir les commandes", href: "/mails?vue=commandes#colis" },
      secondary: null,
    };
  },

  async anniversaire(db, ref, today) {
    const person = await getPerson(db, ref.id);
    if (!person?.birthday) return null;
    const next = nextBirthday(person.birthday, today);
    const first = person.givenName ?? person.displayName;
    const [interactions, events] = await Promise.all([
      listInteractions(db, person.id, 10),
      personEvents(db, person.id, new Date(), new Date(Date.now() + 60 * 86_400_000), 5),
    ]);
    const last = interactions.find((i) => i.occurredAt.getTime() <= Date.now());
    const field = (pattern: RegExp) => person.customFields.find((f) => pattern.test(f.label))?.value ?? null;
    const gift = field(/cadeau/i);
    const address = field(/adresse|ville/i);
    const meeting = events.upcoming[0];
    // L'âge seulement quand l'année est connue : elle est facultative sur une fiche.
    const title =
      next.age !== null
        ? `${person.displayName} ${next.inDays === 0 ? "a" : "aura"} ${next.age} ans`
        : `Anniversaire de ${person.displayName}`;
    const remindOn = next.inDays === 0 ? addDays(today, 1) : next.date;
    return {
      tag: "Anniversaire",
      title,
      when: next.inDays === 0 ? "Aujourd'hui" : `${dayLabel(next.date, today)}${next.inDays > 1 ? `, dans ${next.inDays} jours` : ""}`,
      facts: [
        ...(last ? [{ label: "Dernier échange", value: `${INTERACTION_KINDS[last.kind]} ${ago(localDate(last.occurredAt), today)}` }] : []),
        ...(person.giftIdeas ? [{ label: "Idées notées", value: person.giftIdeas }] : []),
        ...(gift ? [{ label: "Précédent cadeau", value: gift }] : []),
        ...(address ? [{ label: "Adresse", value: address }] : []),
      ],
      links: [
        { kind: "Contact", label: `Fiche de ${first}`, href: `/contacts/${person.id}` },
        ...(meeting
          ? [
              {
                kind: "Agenda",
                label: `${meeting.title} · ${shortDay(localDate(meeting.start))}${meeting.allDay ? "" : ` à ${localTime(meeting.start)}`}`,
                href: `/agenda/evenements/${meeting.id}`,
              },
            ]
          : []),
      ],
      // Un brouillon seulement : SYLAS n'envoie rien, Alex copie le texte là où il écrit.
      primary: {
        kind: "draft",
        label: "Écrire un message",
        text: `Joyeux anniversaire ${first} !${next.age !== null ? ` ${next.age} ans, ça se fête.` : ""} Je pense bien à toi aujourd'hui. À très vite !`,
        hint: "Brouillon seulement : rien ne part. Copie-le là où tu écris.",
      },
      secondary: {
        kind: "call",
        label: "Rappeler plus tard",
        path: "/api/tasks",
        method: "POST",
        body: { title: `Souhaiter l'anniversaire de ${first}`, dueOn: remindOn, status: "todo" },
        notice: `Rappel noté pour ${remindOn === today ? "aujourd'hui" : shortDay(remindOn)}.`,
        keepOpen: true,
      },
    };
  },

  async voyage(db, ref, today) {
    const trip = await getTrip(db, ref.id, today);
    if (!trip) return null;
    const [tickets, checklist, away] = await Promise.all([
      listTickets(db, { tripId: trip.id }, today),
      tripChecklist(db, trip.id),
      (await isModuleEnabled(db, "maison-streameo")) ? getAwayPlan(db, trip.id) : Promise.resolve(null),
    ]);
    // Le trajet aller : le premier transport du voyage qui a une heure.
    const transport = tickets
      .filter((t) => ["flight", "train", "bus", "boat"].includes(t.category) && t.startsAt)
      .sort((a, b) => a.startsAt!.getTime() - b.startsAt!.getTime())[0];
    const home = "Europe/Brussels";
    const zone = zoneOfCountry(transport?.countryCode);
    const clock = (at: Date, timeZone: string) =>
      new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at);
    let route: string | null = null;
    if (transport?.startsAt) {
      const arrival = transport.endsAt;
      const there = transport.city ?? "l'arrivée";
      route = `${transport.title} · départ ${clock(transport.startsAt, home)} (heure de Bruxelles)`;
      if (arrival) {
        route +=
          zone && !sameClock(arrival, zone, home)
            ? ` → arrivée ${clock(arrival, zone)} (heure de ${there}, ${clock(arrival, home)} à Bruxelles)`
            : zone
              ? ` → arrivée ${clock(arrival, zone)} (même heure qu'à Bruxelles)`
              : ` → arrivée ${clock(arrival, home)} (heure de Bruxelles ; fuseau de ${there} inconnu)`;
      }
    }
    const done = checklist.filter((t) => t.status === "done").length;
    const awayText =
      away && !away.cancelledAt
        ? `Mode absence prévu${away.awayScene ? " (scène au départ" + (away.backScene ? ", retour le dernier jour)" : ")") : ""}${away.mailboxes.length ? `, réponse automatique sur ${away.mailboxes.length} boîte${away.mailboxes.length > 1 ? "s" : ""}` : ""}`
        : "Pas de mode absence prévu (rien ne se déclenche sans ta validation)";
    return {
      tag: "Voyage",
      title: trip.startsOn && trip.startsOn >= today ? `Départ : ${trip.title}` : trip.title,
      when: trip.startsOn
        ? `${dayLabel(trip.startsOn, today)}${transport?.startsAt && localDate(transport.startsAt) === trip.startsOn ? `, ${clock(transport.startsAt, home)}` : ""}${trip.endsOn ? ` · retour ${shortDay(trip.endsOn)}` : ""}`
        : "Pas encore de dates",
      facts: [
        ...(trip.destination ? [{ label: "Destination", value: trip.destination }] : []),
        { label: "Trajet", value: route ?? "Aucun billet de transport avec une heure : ajoute-le dans Billets" },
        { label: "Maison", value: awayText },
        { label: "Checklist", value: checklist.length ? `${done} sur ${checklist.length} cochés` : "vide" },
      ],
      links: [
        ...(transport ? [{ kind: "Billet", label: transport.title, href: `/hall-of-fame/billets#billet-${transport.id}` }] : []),
        ...(transport?.mailItemId ? [{ kind: "Mail", label: "Le mail du billet", href: `/mails/${transport.mailItemId}` }] : []),
        { kind: "Voyage", label: "Itinéraire", href: `/voyages/${trip.id}#itineraire` },
        { kind: "Carte", label: "La carte des voyages", href: "/voyages/carte" },
      ],
      primary: { kind: "link", label: "Ouvrir le voyage", href: `/voyages/${trip.id}` },
      secondary: { kind: "link", label: "Checklist", href: `/voyages/${trip.id}#checklist` },
    };
  },
};
