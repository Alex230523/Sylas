import { AppError } from "../../lib/errors";
import type { Queryable } from "../../lib/db";
import type { Fiche, FicheRef } from "../../lib/fiche";
import { isModuleEnabled } from "../../lib/modules/settings";
import { addDays, localDate, localTime } from "../../lib/time";
import { meetingUrl } from "../../lib/today-feed";
import { getCalendarEvent } from "../calendar/events";
import { getMailDetail } from "../mail/inbox";
import { listOpenParcels } from "../mail/parcels";
import { getTask, STATUS_LABELS } from "../tasks/tasks";

/**
 * Les adaptateurs de lecture des fenêtres d'Aujourd'hui (plan unique 18) :
 * une fiche par sorte, relue à l'ouverture depuis son module, rien de
 * recopié. Un module coupé ferme sa fiche (403), un élément disparu la
 * dit introuvable (404). Aucune donnée de santé ici : les prises et la
 * séance restent composées depuis le fil (étape 20 du plan).
 */
const MODULE_OF: Record<FicheRef["kind"], string> = { evenement: "agenda", tache: "taches", mail: "mails", colis: "mails" };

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
    const visio = meetingUrl(event.location);
    const href = ref.occurrence ? `/agenda/evenements/${event.id}?occurrence=${ref.occurrence}` : `/agenda/evenements/${event.id}`;
    return {
      tag: event.status === "cancelled" ? "Annulé" : visio ? "Visio" : "Rendez-vous",
      title: event.title,
      when: event.allDay ? `${dayLabel(day, today)}, toute la journée` : `${dayLabel(day, today)}, ${localTime(start)} – ${localTime(end)}`,
      facts: [
        ...(event.location ? [{ label: visio ? "Lien" : "Lieu", value: event.location }] : []),
        ...(event.contextLabel ? [{ label: "Casquette", value: event.contextLabel }] : []),
        { label: "Calendrier", value: event.writable ? event.calendarName : `${event.calendarName} (lecture seule)` },
        ...(event.recurring ? [{ label: "Répétition", value: "Rendez-vous récurrent" }] : []),
        ...(event.notes ? [{ label: "Notes", value: event.notes }] : []),
      ],
      links: [{ kind: "Agenda", label: `La semaine du ${dateLabel(day)}`, href: `/agenda?semaine=${day}` }],
      primary: { kind: "link", label: "Ouvrir le rendez-vous", href },
      // Un lien de visio n'est qu'un lien https du lieu, jamais deviné dans le texte (`meetingUrl`).
      secondary: visio && event.status !== "cancelled" ? { kind: "link", label: "Rejoindre la visio", href: visio, external: true } : null,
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
};
