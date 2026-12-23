import { prescriptionText } from "../sport/exercises";
import { getAiSettings } from "../../ai/settings";
import { audit } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { directionsUrl } from "../../lib/today";
import { weatherAtHour, type Weather } from "../assistant/weather";
import { daySchedule, listIntakeHistory } from "../health/intakes";
import { formatSlot } from "../health/format";
import { HEALTH_CONTEXT, open } from "../health/secure";
import { getTreatment } from "../health/treatments";
import { getReadiness } from "../sport/readiness-store";
import { READINESS_LABELS, READINESS_REASON_LABELS } from "../sport/readiness";
import { FEELINGS, formatDuration } from "../sport/format";
import { listWorkouts, rotationState } from "../sport/workouts";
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
import { listGifts } from "../crm/gifts";
import { listInteractions } from "../crm/interactions";
import { getPerson } from "../crm/people";
import { listTickets } from "../halloffame/tickets";
import { getAwayPlan } from "../home/away";
import { getMailDetail } from "../mail/inbox";
import { getParcel } from "../mail/parcels";
import { getTask, listTasks, STATUS_LABELS, type Task } from "../tasks/tasks";
import { getProject, PROJECT_STATUS_LABELS } from "../tasks/projects";
import { orderContents } from "../inventory/amazon";
import { formatCents } from "../finances/format";
import { getTransaction, listBudgets, monthBudget } from "../finances/overview";
import { communicationDigits, findAmountDue, findIban, findStructuredCommunication } from "../mail/bill-details";
import { findBillOutflow, getBillPayment } from "../mail/bills";
import { getOpenDraft } from "../mail/drafts";
import { mailTaskTitle, taskFromMail } from "../mail/mail-tasks";
import { URGENCY_LABELS } from "../mail/message";
import { importsForMail } from "../documents/imports";
import { describeRecurrence } from "../tasks/recurrence-rules";
import { proposalBatch } from "../finances/proposals";
import { listContexts, topContext } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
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
  seance: "sport",
  prises: "sante",
  echeance: "mails",
  projet: "taches",
  valider: "finances",
};

/**
 * Ce que la route sait de la session (plan unique 20) : le trousseau et la fin de la reconfirmation
 * seulement si elle date de moins de 30 minutes — sans eux, une fiche de santé ne montre que des
 * heures et des nombres —, et la météo, lue seulement quand une fiche la demande.
 */
export type FicheContext = { keyring: Keyring | null; healthUntil: Date | null; weather: () => Promise<Weather | null> };
const LOCKED: FicheContext = { keyring: null, healthUntil: null, weather: async () => null };

/** Le détail médical n'est lu qu'avec le trousseau, et chaque lecture se note au journal (sans contenu). */
async function openHealth(db: Queryable, ctx: FicheContext): Promise<Keyring | null> {
  if (!ctx.keyring || !ctx.healthUntil) return null;
  await audit(db, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "fenetre" } });
  return ctx.keyring;
}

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
const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });
const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Qui a créé un élément, lu dans l'événement de sa création (plan unique 22) : jamais deviné. */
async function createdBy(db: Queryable, itemId: string): Promise<string | null> {
  const actor = (
    await db.query<{ actor: string }>(`SELECT actor FROM events WHERE item_id = $1 AND type = 'item.created' ORDER BY id LIMIT 1`, [itemId])
  ).rows[0]?.actor;
  if (!actor) return null;
  if (actor === "owner") return "par toi";
  if (actor === "ai") return "par l'assistant";
  if (actor.startsWith("automation:")) return "par SYLAS (règle automatique)";
  if (actor === "connector:notion") return "importée de Notion";
  if (actor.startsWith("connector:")) return "importée";
  if (actor.startsWith("member:")) return "par un proche";
  return "par SYLAS";
}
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

export async function readFiche(db: Queryable, ref: FicheRef, today = localDate(), ctx: FicheContext = LOCKED): Promise<Fiche> {
  if (!(await isModuleEnabled(db, MODULE_OF[ref.kind]))) throw new AppError("FORBIDDEN", "ce module est coupé dans Réglages");
  const fiche = await READERS[ref.kind](db, ref, today, ctx);
  if (!fiche) throw new AppError("NOT_FOUND", "cet élément n'existe plus");
  return fiche;
}

/** « suivi sur 14 jours : 12 prises, 2 sautées » : des nombres, sans nom. */
function followUp(history: { status: string }[]): string {
  const taken = history.filter((h) => h.status === "taken").length;
  const skipped = history.filter((h) => h.status === "skipped").length;
  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  return `suivi sur 14 jours : ${plural(taken, "prise")}${skipped ? `, ${plural(skipped, "sautée")}` : ""}`;
}

/**
 * Ce qu'il reste à dépenser ce mois dans le budget de la casquette (plan unique 21) : la somme des
 * restes des catégories de dépense, telle qu'Actual la donne. Rien sans budget pour cette casquette.
 */
async function remainingBudget(db: Queryable, contextId: string | null, today: string): Promise<{ name: string; cents: number } | null> {
  if (!contextId || !(await isModuleEnabled(db, "finances"))) return null;
  const budget = (await listBudgets(db)).find((b) => b.enabled && b.contextId === contextId);
  if (!budget) return null;
  const lines = (await monthBudget(db, budget.connectorId, `${today.slice(0, 7)}-01`)).filter((l) => !l.income);
  return lines.length ? { name: budget.name, cents: lines.reduce((sum, l) => sum + l.balanceCents, 0) } : null;
}

const READERS: Record<FicheRef["kind"], (db: Queryable, ref: FicheRef, today: string, ctx: FicheContext) => Promise<Fiche | null>> = {
  async evenement(db, ref, today, ctx) {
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

    // Un rendez-vous médical (kiné…, plan unique 20) : son événement porte un titre neutre, le détail est dans la Santé.
    const appointment = (await isModuleEnabled(db, "sante"))
      ? (
          await db.query<{ item_id: string; practitioner_item_id: string | null; reason_enc: string | null; notes_enc: string | null }>(
            `SELECT a.item_id, a.practitioner_item_id, a.reason_enc, a.notes_enc FROM health_appointments a JOIN items i ON i.id = a.item_id
              WHERE a.event_item_id = $1 AND i.archived_at IS NULL`,
            [event.id],
          )
        ).rows[0]
      : undefined;
    if (appointment) {
      const keyring = await openHealth(db, ctx);
      const sky = day === today && !event.allDay ? await ctx.weather().then((w) => (w ? weatherAtHour(w, localTime(start)) : null)) : null;
      const practitioner =
        keyring && appointment.practitioner_item_id
          ? (
              await db.query<{ title: string; specialty_enc: string | null }>(
                `SELECT i.title, p.specialty_enc FROM items i LEFT JOIN health_practitioners p ON p.person_item_id = i.id WHERE i.id = $1`,
                [appointment.practitioner_item_id],
              )
            ).rows[0]
          : undefined;
      const specialty = practitioner?.specialty_enc
        ? open(keyring!, practitioner.specialty_enc, HEALTH_CONTEXT.practitionerSpecialty(appointment.practitioner_item_id!))
        : null;
      const reason = keyring ? open(keyring, appointment.reason_enc, HEALTH_CONTEXT.appointmentReason(appointment.item_id)) : null;
      const notes = keyring ? open(keyring, appointment.notes_enc, HEALTH_CONTEXT.appointmentNotes(appointment.item_id)) : null;
      const linked = keyring ? await listLinks(db, appointment.item_id) : [];
      return {
        tag: "Santé",
        title: event.title,
        when,
        facts: [
          ...(event.location ? [{ label: "Adresse", value: event.location }] : []),
          ...(sky ? [{ label: "Météo", value: sky }] : []),
          ...(practitioner ? [{ label: "Avec", value: [practitioner.title, specialty].filter(Boolean).join(" · "), sensitive: true }] : []),
          ...(reason ? [{ label: "Motif", value: reason, sensitive: true }] : []),
          ...(notes ? [{ label: "À dire", value: notes, sensitive: true }] : []),
        ],
        links: [
          ...linked
            .filter((l) => !l.item.archived)
            .map((l) => linkedRow(l.item.kind, l.item.id, l.item.title))
            .filter((l): l is FicheLink => l !== null)
            .map((l) => ({ ...l, sensitive: true })),
          { kind: "Santé", label: "Rendez-vous médicaux", href: "/sante/dossier#rendez-vous" },
        ],
        primary: event.location ? { kind: "link", label: "Itinéraire", href: directionsUrl(event.location), external: true } : null,
        secondary: event.writable && !event.recurring ? { kind: "link", label: "Déplacer", href } : null,
        unavailable: [
          ...(!event.location ? [{ label: "Itinéraire", reason: "pas d'adresse sur le rendez-vous" }] : []),
          ...(!event.writable || event.recurring
            ? [{ label: "Déplacer", reason: event.recurring ? "c'est une série récurrente" : "son calendrier est en lecture seule" }]
            : []),
        ],
        health: keyring && ctx.healthUntil ? { until: ctx.healthUntil.toISOString() } : { locked: true },
      };
    }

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
      // V7, étape 10C : personnes, échanges, engagements et documents réunis pour cette date.
      secondary: {
        kind: "link",
        label: "Préparer",
        href: `/agenda/evenements/${event.id}/preparer${ref.occurrence ? `?occurrence=${ref.occurrence}` : ""}`,
      },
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
        {
          kind: "Agenda",
          label: "Préparer ce rendez-vous",
          href: `/agenda/evenements/${event.id}/preparer${ref.occurrence ? `?occurrence=${ref.occurrence}` : ""}`,
        },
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
    const [links, creator] = await Promise.all([listLinks(db, task.id), createdBy(db, task.id)]);
    const live = links.filter((l) => !l.item.archived);
    // D'où vient la tâche : l'élément dont elle est « créée depuis », sinon personne.
    const source = live.find((l) => l.relation === "created_from" && l.outgoing)?.item ?? null;
    const sourceMail = source?.kind === "mail" ? await getMailDetail(db, source.id) : null;
    // La facture qu'elle règle : le mail d'origine, ou un mail relié, quand le tri l'a reconnu comme facture.
    const billId = sourceMail?.triage.type === "facture" ? sourceMail.itemId : null;
    const bill =
      billId !== null
        ? sourceMail
        : await (async () => {
            for (const l of live.filter((x) => x.item.kind === "mail")) {
              const m = await getMailDetail(db, l.item.id);
              if (m?.triage.type === "facture") return m;
            }
            return null;
          })();
    const billText = bill ? `${bill.subject}\n${bill.bodyText ?? ""}` : "";
    const billAmount = bill ? findAmountDue(billText) : null;
    const communication = bill ? findStructuredCommunication(billText) : null;
    const financesOn = await isModuleEnabled(db, "finances");
    // Le mouvement : une transaction reliée (avance à se faire rembourser…), sinon la sortie qui porte la communication de la facture.
    const movement = financesOn
      ? await (async () => {
          const linked = live.find((l) => l.item.kind === "transaction")?.item;
          if (linked) {
            const t = await getTransaction(db, linked.id);
            if (t) return { itemId: t.itemId, bookedOn: t.bookedOn, amountCents: t.amountCents, linked: true };
          }
          if (communication && bill) {
            const out = await findBillOutflow(db, communicationDigits(communication), addDays(localDate(bill.receivedAt), -3));
            if (out) return { ...out, linked: false };
          }
          return null;
        })()
      : null;
    const amountCents = movement?.linked ? Math.abs(movement.amountCents) : billAmount;
    const origin = [
      creator,
      source?.kind === "mail"
        ? `depuis le mail « ${source.title} »`
        : source?.kind === "task"
          ? "répétition de la tâche précédente"
          : source
            ? `depuis « ${source.title} »`
            : null,
    ]
      .filter(Boolean)
      .join(", ");
    const repeat = task.recurrence
      ? `${describeRecurrence(task.recurrence)}${task.recurrenceBasis === "completion" ? ", après chaque fois faite" : ""}${
          task.seriesDueOn ? ` · cette fois reportée, la série reste au ${dateLabel(task.seriesDueOn)}` : ""
        }`
      : null;
    const tomorrow = addDays(today, 1);
    const closedReason = task.status === "done" ? "la tâche est déjà faite" : "la tâche est annulée";
    return {
      tag: "Tâche",
      title: task.title,
      when: due ? `${dayLabel(due, today)}${task.dueTime ? `, ${task.dueTime}` : ""}` : "Sans date",
      facts: [
        { label: "État", value: STATUS_LABELS[task.status] },
        ...(task.dueOn ? [{ label: "Échéance", value: `${dateLabel(task.dueOn)}${task.dueTime ? ` à ${task.dueTime}` : ""}` }] : []),
        ...(amountCents !== null ? [{ label: "Montant", value: formatCents(amountCents) }] : []),
        ...(task.contextLabel ? [{ label: "Contexte", value: task.contextLabel }] : []),
        ...(origin ? [{ label: "Créée", value: origin }] : []),
        ...(repeat ? [{ label: "Répétition", value: repeat }] : []),
        ...(task.estimateMinutes ? [{ label: "Durée prévue", value: `${task.estimateMinutes} min` }] : []),
        ...(task.subtasksTotal ? [{ label: "Sous-tâches", value: `${task.subtasksOpen} sur ${task.subtasksTotal} à faire` }] : []),
        ...(task.waitingFor ? [{ label: "En attente de", value: task.waitingFor }] : []),
        ...(task.notes ? [{ label: "Notes", value: task.notes }] : []),
      ],
      links: [
        ...(bill ? [{ kind: "Facture", label: bill.subject || "(sans objet)", fiche: `echeance:${bill.itemId}` }] : []),
        ...(sourceMail && !bill ? [{ kind: "Mail", label: sourceMail.subject || "(sans objet)", fiche: `mail:${sourceMail.itemId}` }] : []),
        ...(movement
          ? [
              {
                kind: "Finances",
                label: `${movement.linked ? "Mouvement" : "Sortie"} du ${dateLabel(movement.bookedOn)} · ${formatCents(movement.amountCents)}`,
                href: `/finances/transactions/${movement.itemId}`,
              },
            ]
          : []),
        { kind: "Tâche", label: "Ouvrir la tâche", href: `/taches/${task.id}` },
        ...(task.parentTaskId && task.parentTitle
          ? [{ kind: "Tâche parente", label: task.parentTitle, fiche: `tache:${task.parentTaskId}` }]
          : []),
        // Le projet s'ouvre dans sa propre fenêtre (plan unique 21) : dossier, dépôt, tâches restantes.
        ...(task.projectId && task.projectTitle ? [{ kind: "Projet", label: task.projectTitle, fiche: `projet:${task.projectId}` }] : []),
        ...(open ? [{ kind: "Concentration", label: "Travailler dessus", href: `/concentration?tache=${task.id}` }] : []),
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
      // Une tâche répétée ne déplace que cette fois-ci : la série garde son rythme (plan unique 22).
      secondary: open
        ? {
            kind: "call",
            label: "Reporter à demain",
            path: `/api/tasks/${task.id}/reporter`,
            method: "POST",
            body: { to: tomorrow },
            notice: "Tâche reportée à demain.",
          }
        : null,
      unavailable: open
        ? []
        : [
            { label: "Marquer faite", reason: closedReason },
            { label: "Reporter à demain", reason: closedReason },
          ],
    };
  },

  async mail(db, ref, today) {
    const mail = await getMailDetail(db, ref.id);
    if (!mail) return null;
    const from = mail.from?.name || mail.from?.address || "Expéditeur inconnu";
    const received = localDate(mail.receivedAt);
    // Le résumé du tri d'abord (« Signer et renvoyer avant vendredi »), sinon l'aperçu du mail.
    const summary = mail.triageDetail.summary ?? mail.summary;
    const [draft, task, account, contexts, imports] = await Promise.all([
      getOpenDraft(db, mail.itemId),
      taskFromMail(db, mail.itemId),
      db.query<{ status: string; enabled: boolean }>(`SELECT status, enabled FROM connectors WHERE id = $1`, [mail.connectorId]),
      listContexts(db),
      isModuleEnabled(db, "documents").then((on) =>
        on ? importsForMail(db, mail.itemId) : new Map<string, { documentId: string | null }>(),
      ),
    ]);
    const urgency = mail.triage.urgency ?? 0;
    const files = mail.attachments.filter((a) => !a.inline);
    // Une pièce jointe se télécharge chez le fournisseur : supprimé là-bas, ou compte débranché, elle n'est plus disponible.
    const state = account.rows[0];
    const unreachable = mail.removedRemotely
      ? "supprimée chez le fournisseur"
      : !state?.enabled || state.status === "needs_auth" || state.status === "error"
        ? "compte mail débranché (Réglages › Mails)"
        : null;
    const filed = files.flatMap((a) => {
      const documentId = imports.get(a.id)?.documentId;
      return documentId ? [{ kind: "Pièce jointe", label: a.filename, href: `/documents/${documentId}` }] : [];
    });
    const context = contexts.find((c) => c.id === mail.contextId) ?? null;
    const top = context ? (contexts.find((c) => c.id === topContext(contexts, context.id)) ?? context) : null;
    const project = top && isProjectContext(top) ? top : null;
    const tag = mail.triage.dueOn ? "Échéance" : "Mail";
    return {
      tag,
      title: mail.subject || "(sans objet)",
      // La priorité haute ou critique se dit avec l'expéditeur et la date, comme sur la maquette.
      when: `${from} · reçu ${received === today ? "aujourd'hui" : `le ${dateLabel(received)}`} à ${localTime(mail.receivedAt)}${
        urgency >= 3 ? ` · ${URGENCY_LABELS[urgency]}` : ""
      }`,
      facts: [
        ...(summary ? [{ label: "En résumé", value: summary }] : []),
        ...(files.length
          ? [
              {
                label: files.length > 1 ? "Pièces jointes" : "Pièce jointe",
                value: `${files.map((a) => a.filename).join(", ")}${unreachable ? ` · indisponible : ${unreachable}` : ""}`,
              },
            ]
          : []),
        ...(mail.triage.dueOn ? [{ label: "Échéance", value: dayLabel(mail.triage.dueOn, today) }] : []),
        ...(mail.triageDetail.dueReason ? [{ label: "Pourquoi", value: mail.triageDetail.dueReason }] : []),
        ...(draft
          ? [{ label: "Réponse prête", value: `oui, à relire${draft.aiGenerated && !draft.editedByOwner ? " (préparée par SYLAS)" : ""}` }]
          : mail.triage.needsReply
            ? [{ label: "Réponse prête", value: "pas encore" }]
            : []),
        ...(mail.contextLabel && !project ? [{ label: "Casquette", value: mail.contextLabel }] : []),
        { label: "Compte", value: mail.accountLabel },
      ],
      links: [
        ...(project
          ? [
              {
                kind: "Projet",
                label: [project.label, context && context.id !== project.id ? context.label : null].filter(Boolean).join(" · "),
                href: `/projets/${project.id}`,
              },
            ]
          : []),
        // La tâche liée : celle qui existe déjà, sinon un geste qui la crée (jamais deux).
        task
          ? { kind: "Tâche", label: task.title, fiche: `tache:${task.id}` }
          : {
              kind: "Tâche",
              label: `Créer « ${mailTaskTitle({ summary, subject: mail.subject })} »`,
              call: { path: `/api/mails/${mail.itemId}/tache`, method: "POST" as const, body: {} },
            },
        // Une facture a sa propre fenêtre (plan unique 21) : montant, communication, « Marquer payée ».
        ...(mail.triage.type === "facture" ? [{ kind: "Échéance", label: "Fenêtre de la facture", fiche: `echeance:${mail.itemId}` }] : []),
        ...filed,
      ],
      // Aucun envoi d'ici : la réponse se relit, et part du mail, après un clic sur « Envoyer ».
      primary: draft ? { kind: "link", label: "Relire la réponse", href: `/mails/${mail.itemId}#reponse` } : null,
      secondary: { kind: "link", label: "Ouvrir le mail", href: `/mails/${mail.itemId}` },
      unavailable: draft
        ? []
        : [
            {
              label: "Relire la réponse",
              reason: mail.triage.needsReply
                ? "aucune réponse préparée : écris-la ou demande-la depuis le mail"
                : "ce mail n'attend pas de réponse",
            },
          ],
    };
  },

  async valider(db, _ref, today) {
    if (!(await isModuleEnabled(db, "finances"))) return null;
    const { proposals, threshold, failedWrites, aiCostEur } = await proposalBatch(db);
    const sure = proposals.filter((p) => p.confidence >= threshold);
    const unsure = proposals.filter((p) => p.confidence < threshold);
    const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
    const months = [...new Set(proposals.map((p) => p.bookedOn.slice(0, 7)))];
    const monthName = months.length === 1 ? MONTH.format(new Date(`${months[0]}-15T12:00:00Z`)) : null;
    const budgets = [...new Set(proposals.map((p) => p.budget))];
    const times = proposals.map((p) => p.suggestedAt).sort((a, b) => a.getTime() - b.getTime());
    const at = (d: Date) => `${dayLabel(localDate(d), today).toLowerCase()} à ${localTime(d)}`;
    const look = (p: (typeof proposals)[number]) =>
      `« ${p.label} » ${formatCents(p.amountCents)} → ${p.category} (${Math.round(p.confidence * 100)} %)`;
    const categories = [...proposals.reduce((m, p) => m.set(p.category, (m.get(p.category) ?? 0) + 1), new Map<string, number>())]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, n]) => `${name} ${n}`);
    const retry = failedWrites.length
      ? ({
          kind: "call",
          label: "Réessayer les échecs",
          path: "/api/finances/ecritures",
          method: "POST",
          body: {},
          notice: "Écritures relancées.",
          reload: true,
        } as const)
      : null;
    const oneByOne = { kind: "link", label: "Voir une par une", href: "/finances/transactions?vue=a-classer" } as const;
    const percent = Math.round(threshold * 100);
    return {
      tag: "À valider",
      title: proposals.length
        ? `Classer ${plural(proposals.length, "transaction")}${monthName ? ` de ${monthName}` : ""}`
        : failedWrites.length
          ? "Catégories à réécrire dans Actual"
          : "Rien à valider",
      when: times.length ? `Proposé par SYLAS ${at(times[times.length - 1]!)}` : "Aucune proposition en attente",
      facts: [
        ...(proposals.length
          ? [
              { label: "Provenance", value: `Claude, classement des dépenses · ${budgets.join(", ")}` },
              {
                label: "Heure",
                // Un lot fait dans la même minute a une seule heure.
                value:
                  at(times[0]!) === at(times[times.length - 1]!) ? at(times[0]!) : `de ${at(times[0]!)} à ${at(times[times.length - 1]!)}`,
              },
              {
                label: "Volume",
                value: `${plural(proposals.length, "transaction")} · ${formatCents(proposals.reduce((n, p) => n + p.amountCents, 0))}`,
              },
              { label: "Sûres", value: `${sure.length} sur ${proposals.length} (au moins ${percent} %)` },
              {
                label: "À regarder",
                value: unsure.length
                  ? `${unsure.length} : ${unsure.slice(0, 4).map(look).join(" · ")}${unsure.length > 4 ? " · …" : ""}`
                  : "aucune",
              },
              { label: "Catégories", value: categories.join(", ") },
              {
                label: "Coût IA",
                value:
                  aiCostEur === null ? "inconnu (aucun appel retrouvé)" : aiCostEur < 0.005 ? "moins de 0,01 €" : EUR.format(aiCostEur),
              },
            ]
          : []),
        ...(failedWrites.length
          ? [
              {
                label: "Écritures en échec",
                value: `${failedWrites.length} : ${failedWrites
                  .slice(0, 3)
                  .map((f) => `« ${f.label} »`)
                  .join(", ")} — Actual ne répondait pas`,
              },
            ]
          : []),
      ],
      links: [
        {
          kind: "Finances",
          label: `Revue du mois${monthName ? ` de ${monthName}` : ""}`,
          href: months.length === 1 ? `/finances/revue?mois=${months[0]}` : "/finances/revue",
        },
        ...(proposals.length && retry ? [{ kind: "Finances", label: "Voir une par une", href: oneByOne.href }] : []),
      ],
      // « Tout valider » montre d'abord le périmètre et ce qui est incertain ; il ne vaut que pour ce lot.
      primary: proposals.length
        ? {
            kind: "confirm",
            label: "Tout valider",
            scope: [
              `${plural(proposals.length, "catégorie")} proposée${proposals.length > 1 ? "s" : ""} par Claude, ${budgets.join(", ")}.`,
              `${sure.length} sûre${sure.length > 1 ? "s" : ""} (au moins ${percent} %).`,
              unsure.length ? `${unsure.length} à regarder : ${unsure.map(look).join(" · ")}.` : "Aucune incertaine.",
              "Elles partent vers Actual à la prochaine synchronisation ; une catégorie se change ensuite une par une.",
            ],
            confirmLabel: `Valider les ${proposals.length}`,
            path: "/api/finances/propositions",
            method: "POST",
            body: { itemIds: proposals.map((p) => p.itemId) },
            notice: "Catégories validées.",
          }
        : retry,
      secondary: proposals.length ? (retry ?? oneByOne) : null,
      unavailable: proposals.length ? [] : [{ label: "Tout valider", reason: "aucune catégorie proposée en attente" }],
    };
  },

  async colis(db, ref, today) {
    const parcel = await getParcel(db, ref.id);
    if (!parcel) return null;
    const STATUS = { ordered: "Commandé", shipped: "Expédié", delivered: "Livré", returned: "Retourné", cancelled: "Annulé" } as const;
    const [links, contents] = await Promise.all([
      listLinks(db, parcel.itemId),
      parcel.orderNumber && (await isModuleEnabled(db, "inventaire")) ? orderContents(db, parcel.orderNumber) : null,
    ]);
    // Le lien de suivi vient d'un mail (contenu externe) : seulement une adresse https entière.
    const tracking = parcel.trackingUrl && /^https:\/\/[^\s]+$/.test(parcel.trackingUrl) ? parcel.trackingUrl : null;
    const open = parcel.status === "ordered" || parcel.status === "shipped";
    const mails = links.filter((l) => l.item.kind === "mail" && !l.item.archived).map((l) => l.item);
    const unavailable: FicheUnavailable[] = [];
    if (!tracking) unavailable.push({ label: "Suivre le colis", reason: "aucun lien de suivi dans les mails reçus pour ce colis" });
    if (!open)
      unavailable.push({
        label: "Marquer reçu",
        reason:
          parcel.status === "delivered"
            ? `déjà reçu${parcel.deliveredOn ? ` le ${dateLabel(parcel.deliveredOn)}` : ""}`
            : `colis ${STATUS[parcel.status].toLowerCase()}`,
      });
    const received = open
      ? ({
          kind: "call",
          label: "Marquer reçu",
          path: `/api/parcels/${parcel.itemId}`,
          method: "PATCH",
          body: { status: "delivered" },
          notice: "Colis noté reçu.",
        } as const)
      : null;
    const items = contents?.items ?? [];
    return {
      tag: "Colis",
      title: parcel.title,
      when:
        open && parcel.expectedOn
          ? `Attendu : ${dayLabel(parcel.expectedOn, today).toLowerCase()}`
          : parcel.status === "delivered" && parcel.deliveredOn
            ? `Reçu le ${dateLabel(parcel.deliveredOn)}`
            : STATUS[parcel.status],
      facts: [
        // Le créneau n'est connu qu'au jour près : les mails de livraison ne donnent pas d'heure fiable.
        ...(open
          ? [
              {
                label: "Créneau",
                value: parcel.expectedOn ? `${dayLabel(parcel.expectedOn, today)}, sans heure annoncée` : "pas encore annoncé",
              },
            ]
          : []),
        ...(items.length
          ? [
              {
                label: "Contenu",
                value: `${items
                  .slice(0, 3)
                  .map((i) => `${i.quantity > 1 ? `${i.quantity} × ` : ""}${i.name}`)
                  .join(" · ")}${items.length > 3 ? ` · et ${items.length - 3} autre${items.length > 4 ? "s" : ""}` : ""}`,
              },
            ]
          : []),
        { label: "Commande", value: [parcel.merchant, parcel.orderNumber ?? ""].filter(Boolean).join(" · ") },
        { label: "État", value: STATUS[parcel.status] },
        ...(parcel.carrier ? [{ label: "Transporteur", value: parcel.carrier }] : []),
        ...(parcel.trackingNumber ? [{ label: "Suivi", value: parcel.trackingNumber }] : []),
        ...(contents?.totalCents != null && contents.currency === "EUR"
          ? [{ label: "Prix", value: formatCents(contents.totalCents) }]
          : []),
        ...(parcel.returnUntil && parcel.status !== "returned" && parcel.status !== "cancelled"
          ? [
              {
                label: "Retour",
                value:
                  parcel.returnUntil >= today
                    ? `possible jusqu'au ${dateLabel(parcel.returnUntil)}`
                    : `délai fini le ${dateLabel(parcel.returnUntil)}`,
              },
            ]
          : []),
      ],
      links: [
        // La confirmation de commande et le mail d'expédition : les mails qui ont fait le colis.
        ...mails.slice(0, 4).map((l) => ({ kind: "Mail", label: l.title, href: `/mails/${l.id}` })),
        { kind: "Mails", label: "Toutes les commandes", href: "/mails?vue=commandes#colis" },
      ],
      // Un colis sans suivi reste un colis : « Marquer reçu » passe alors en action principale.
      primary: tracking ? { kind: "link", label: "Suivre le colis", href: tracking, external: true } : received,
      secondary: tracking ? received : null,
      unavailable,
    };
  },

  async echeance(db, ref, today) {
    const mail = await getMailDetail(db, ref.id);
    // Une échéance est une facture ; un autre mail à date garde sa fiche de mail.
    if (!mail || mail.triage.type !== "facture") return null;
    const text = `${mail.subject}\n${mail.bodyText ?? ""}`;
    const communication = findStructuredCommunication(text);
    const iban = findIban(text);
    const amount = findAmountDue(text);
    const received = localDate(mail.receivedAt);
    const [payment, outflow, links, budget] = await Promise.all([
      getBillPayment(db, mail.itemId),
      communication && (await isModuleEnabled(db, "finances"))
        ? findBillOutflow(db, communicationDigits(communication), addDays(received, -3))
        : null,
      listLinks(db, mail.itemId),
      remainingBudget(db, mail.contextId, today),
    ]);
    const due = mail.triage.dueOn;
    const late = due !== null && due < today && !payment;
    const from = mail.from?.name || mail.from?.address || "Expéditeur inconnu";
    const task = links.find((l) => l.item.kind === "task" && !l.item.archived)?.item;
    const unavailable: FicheUnavailable[] = [];
    if (payment) unavailable.push({ label: "Marquer payée", reason: `déjà notée payée le ${dateLabel(payment.paidOn)}` });
    if (!communication)
      unavailable.push({ label: "Copier la communication", reason: "le mail ne contient pas de communication structurée valide" });
    return {
      tag: "Échéance",
      title: mail.subject || "(sans objet)",
      when: due ? `${late ? "En retard depuis" : "À payer"} : ${dayLabel(due, today).toLowerCase()}` : "Date limite non précisée",
      facts: [
        { label: "Date limite", value: due ? dateLabel(due) : "non précisée dans le mail" },
        { label: "Montant", value: amount !== null ? formatCents(amount) : "non précisé dans le mail" },
        { label: "Tiers", value: from },
        ...(iban ? [{ label: "Compte", value: iban }] : []),
        ...(communication ? [{ label: "Communication", value: communication }] : []),
        ...(budget ? [{ label: "Budget restant", value: `${formatCents(budget.cents)} ce mois · ${budget.name}` }] : []),
        {
          label: "État",
          value: payment
            ? `payée le ${dateLabel(payment.paidOn)} (noté dans SYLAS)`
            : outflow
              ? `une sortie de ${formatCents(outflow.amountCents)} porte cette communication (${dateLabel(outflow.bookedOn)})`
              : late
                ? "en retard"
                : "à payer",
        },
      ],
      links: [
        { kind: "Mail reçu", label: `${from} · ${dateLabel(received)}`, href: `/mails/${mail.itemId}` },
        ...(outflow
          ? [
              {
                kind: "Finances",
                label: `Sortie du ${dateLabel(outflow.bookedOn)} · ${formatCents(outflow.amountCents)}`,
                href: `/finances/transactions/${outflow.itemId}`,
              },
            ]
          : []),
        ...(task ? [{ kind: "Tâche", label: task.title, fiche: `tache:${task.id}` }] : []),
      ],
      // Un statut local : SYLAS ne vire rien et n'écrit aucune transaction (la dépense arrive par la banque).
      primary: payment
        ? null
        : {
            kind: "call",
            label: "Marquer payée",
            path: `/api/mails/${mail.itemId}/payee`,
            method: "POST",
            body: {},
            notice: "Facture notée payée dans SYLAS. Aucun virement n'est parti.",
            keepOpen: true,
          },
      secondary: communication
        ? { kind: "copy", label: "Copier la communication", text: communication, notice: `Communication copiée : ${communication}` }
        : null,
      unavailable,
    };
  },

  async projet(db, ref, today) {
    const project = await getProject(db, ref.id);
    if (!project) return null;
    const [tasks, links] = await Promise.all([listTasks(db, { projectId: project.id, today }), listLinks(db, project.id)]);
    const top = tasks.filter((t) => !t.parentTaskId);
    // Les tâches restantes, la plus proche à échéance d'abord, puis l'ordre du projet.
    const remaining = top
      .filter((t) => t.status !== "done" && t.status !== "cancelled")
      .sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || a.position - b.position);
    // La bonne tâche : la première qui n'attend personne.
    const next = remaining.find((t) => t.status !== "waiting" && t.status !== "someday");
    const finished = project.status === "done";
    const where = [project.contextLabel, project.parentTitle].filter(Boolean).join(" › ");
    const filing = project.filingOn;
    const unavailable: FicheUnavailable[] = [];
    const nobody = finished
      ? "le projet est terminé"
      : remaining.length
        ? "les tâches restantes attendent quelqu'un ou sont pour plus tard"
        : "aucune tâche restante dans ce projet";
    if (!next || finished) {
      unavailable.push({ label: "Commencer", reason: nobody }, { label: "Reporter", reason: nobody });
    } else if (next.recurrence) {
      unavailable.push({ label: "Reporter", reason: `« ${next.title} » se répète : reporte une date depuis la tâche` });
    }
    const dueLabel = (t: Task) => (t.dueOn ? ` (${dayLabel(t.dueOn, today).toLowerCase()})` : "");
    return {
      tag: "Projet",
      title: project.title,
      when: filing
        ? `Dépôt : ${dayLabel(filing, today).toLowerCase()}${filing > today ? `, dans ${daysBetween(today, filing)} jours` : filing < today ? ", date passée" : ""}`
        : "Pas de date de dépôt notée",
      facts: [
        ...(where ? [{ label: "Projet", value: where }] : []),
        {
          label: "Dossier",
          value: `${project.title}${project.status === "active" ? "" : ` · ${PROJECT_STATUS_LABELS[project.status].toLowerCase()}`}`,
        },
        { label: "Date de dépôt", value: filing ? dateLabel(filing) : "non notée (page du projet)" },
        {
          label: "Tâches restantes",
          value: remaining.length
            ? `${remaining.length} sur ${top.length} · ${remaining
                .slice(0, 3)
                .map((t) => `${t.title}${dueLabel(t)}`)
                .join(" · ")}`
            : top.length
              ? "aucune, tout est fait"
              : "aucune tâche dans ce projet",
        },
        {
          label: "Montant demandé",
          value: project.requestedEur !== null ? formatCents(Math.round(project.requestedEur * 100)) : "non noté (page du projet)",
        },
      ],
      links: [
        ...links
          .filter((l) => !l.item.archived && (l.item.kind === "document" || l.item.kind === "mail" || l.item.kind === "note"))
          .slice(0, 5)
          .map((l) =>
            l.item.kind === "document"
              ? { kind: "Annexe", label: l.item.title, href: `/documents/${l.item.id}` }
              : l.item.kind === "mail"
                ? { kind: "Échange", label: l.item.title, href: `/mails/${l.item.id}` }
                : { kind: "Note", label: l.item.title, href: `/notes/${l.item.id}` },
          ),
        { kind: "Tâches", label: "Liste des tâches du projet", href: `/taches/projets/${project.id}` },
      ],
      primary: next && !finished ? { kind: "link", label: "Commencer", href: `/concentration?tache=${next.id}` } : null,
      secondary:
        next && !finished && !next.recurrence
          ? {
              kind: "date",
              label: "Reporter",
              prompt: `Nouvelle date pour « ${next.title} »`,
              path: `/api/tasks/${next.id}`,
              method: "PATCH",
              body: {},
              field: "dueOn",
              min: today,
              value: next.dueOn && next.dueOn >= today ? addDays(next.dueOn, 1) : addDays(today, 1),
              notice: "Tâche reportée.",
            }
          : null,
      unavailable,
    };
  },

  async anniversaire(db, ref, today) {
    const person = await getPerson(db, ref.id);
    if (!person?.birthday) return null;
    const next = nextBirthday(person.birthday, today);
    const first = person.givenName ?? person.displayName;
    const [interactions, gifts, events] = await Promise.all([
      listInteractions(db, person.id, 10),
      listGifts(db, { personId: person.id }),
      personEvents(db, person.id, new Date(), new Date(Date.now() + 60 * 86_400_000), 5),
    ]);
    const last = interactions.find((i) => i.occurredAt.getTime() <= Date.now());
    const field = (pattern: RegExp) => person.customFields.find((f) => pattern.test(f.label))?.value ?? null;
    const given = gifts.find((g) => g.status === "given");
    const gift = given ? `${given.title} (${given.givenOn!.slice(0, 4)})` : field(/cadeau/i);
    const planned = gifts.find((g) => g.status === "bought");
    const ideas = [person.giftIdeas, ...gifts.filter((g) => g.status === "idea").map((g) => g.title)].filter(Boolean).join("\n");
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
        ...(planned ? [{ label: "Cadeau acheté", value: planned.title }] : []),
        ...(ideas ? [{ label: "Idées notées", value: ideas }] : []),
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

  async seance(db, ref, today, ctx) {
    const day = ref.id;
    const state = await rotationState(db, day);
    const plan = state.plan;
    if (plan.kind === "none" || !plan.routine) return null;
    const routine = plan.routine;
    // La forme du jour vient des mesures de santé : seulement après une reconfirmation récente.
    const healthOpen = Boolean(ctx.keyring && ctx.healthUntil);
    const readiness = healthOpen && state.readinessEnabled ? await getReadiness(db, day) : null;
    const last = (await listWorkouts(db, { status: "done", limit: 60 })).find(
      (w) => w.routineId === routine.id && localDate(w.startedAt) < day,
    );
    const done = plan.kind === "done";
    return {
      tag: "Séance",
      title: `Séance : ${routine.name}`,
      when:
        plan.kind === "rest"
          ? `Repos aujourd'hui · prochaine séance ${shortDay(plan.nextDay)}`
          : done
            ? `${dayLabel(day, today)} · faite`
            : `${dayLabel(day, today)} · prévue`,
      facts: [
        ...(routine.exercises.length
          ? [{ label: "Exercices", value: prescriptionText(routine.exercises) }]
          : routine.content
            ? [{ label: "Exercices", value: routine.content }]
            : []),
        ...(last
          ? [
              {
                label: "La dernière fois",
                value: [
                  shortDay(localDate(last.startedAt)),
                  last.durationSeconds ? formatDuration(last.durationSeconds) : "",
                  last.feeling ? `ressenti : ${FEELINGS[last.feeling - 1]?.toLowerCase()}` : "",
                  last.light ? "version allégée" : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
              },
            ]
          : []),
        ...(readiness
          ? [
              {
                label: "Forme du jour",
                value: [READINESS_LABELS[readiness.level], ...readiness.reasons.map((r) => READINESS_REASON_LABELS[r])].join(" · "),
                sensitive: true,
              },
            ]
          : []),
        ...(readiness && (readiness.level === "low" || readiness.level === "fair") && routine.lightContent
          ? [{ label: "Version allégée", value: routine.lightContent, sensitive: true }]
          : []),
      ],
      links: [
        { kind: "Plan", label: "Jours d'entraînement et rotation", href: "/sport/plan#jours" },
        { kind: "Progrès", label: "Temps d'entraînement par semaine", href: "/sport/progres#volume" },
      ],
      // Une séance déjà faite aujourd'hui ne se démarre pas une seconde fois.
      primary: done ? null : { kind: "link", label: "Démarrer la séance", href: "/sport/seances#ajouter" },
      secondary: null,
      unavailable: [
        ...(done ? [{ label: "Démarrer la séance", reason: "la séance du jour est déjà faite" }] : []),
        { label: "Déplacer", reason: "la rotation suit tes jours d'entraînement : change-les dans Sport › Plan" },
      ],
      health: state.readinessEnabled
        ? healthOpen && ctx.healthUntil
          ? { until: ctx.healthUntil.toISOString() }
          : { locked: true }
        : undefined,
    };
  },

  async prises(db, ref, today, ctx) {
    const [date, time] = ref.id.split("T") as [string, string];
    const keyring = await openHealth(db, ctx);
    const slot = (await daySchedule(db, date, keyring)).find((s) => s.time === time);
    if (!slot) return null;
    // Même écriture que la ligne du fil (« 8 h », « 23 h 57 ») : la fenêtre reprend le libellé qu'on vient de cliquer.
    const hour = formatSlot(time);
    const taken = slot.entries.filter((e) => e.status === "taken").length;
    const skipped = slot.entries.filter((e) => e.status === "skipped").length;
    const body = { date, time };
    const facts: Fiche["facts"] = [
      { label: "Créneau", value: `${dayLabel(date, today)} à ${hour}` },
      { label: "À prendre", value: `${slot.pending} sur ${slot.entries.length}` },
      ...(taken || skipped
        ? [
            {
              label: "Déjà noté",
              value: [taken ? `${taken} pris` : "", skipped ? `${skipped} sauté${skipped > 1 ? "s" : ""}` : ""].filter(Boolean).join(", "),
            },
          ]
        : []),
    ];
    if (keyring) {
      const history = await listIntakeHistory(db, keyring, 14);
      for (const entry of slot.entries) {
        const treatment = await getTreatment(db, keyring, entry.treatmentId);
        if (!treatment) continue;
        const followed = history.filter((h) => h.treatmentId === entry.treatmentId);
        facts.push({
          label: treatment.name,
          value: [
            entry.dose,
            treatment.details,
            treatment.daysLeft !== null ? `stock : ${treatment.daysLeft} jour${treatment.daysLeft > 1 ? "s" : ""}` : "",
            followUp(followed),
            entry.status === "taken" ? "pris" : entry.status === "skipped" ? "sauté" : "",
          ]
            .filter(Boolean)
            .join(" · "),
          sensitive: true,
        });
      }
    }
    return {
      tag: "Prise",
      title: `Prises de ${hour}`,
      when: `${dayLabel(date, today)}, ${hour}`,
      facts,
      links: [
        { kind: "Courses", label: "Liste de courses", href: "/courses" },
        { kind: "Santé", label: "Détail et historique des prises", href: "/sante/prises#detail" },
      ],
      // Le créneau exact (jour et heure) part avec l'action ; un créneau entièrement noté n'offre plus rien.
      primary: slot.pending
        ? { kind: "call", label: "C'est pris", path: "/api/medical/slots", method: "POST", body, notice: "Prises notées." }
        : null,
      secondary: slot.pending
        ? {
            kind: "call",
            label: time >= "17:00" ? "Pas ce soir" : "Pas cette fois",
            path: "/api/medical/slots/saute",
            method: "POST",
            body,
            notice: "Prises sautées.",
          }
        : null,
      unavailable: slot.pending ? [] : [{ label: "C'est pris", reason: "tout ce créneau est déjà noté" }],
      health: keyring && ctx.healthUntil ? { until: ctx.healthUntil.toISOString() } : { locked: true },
    };
  },
};
