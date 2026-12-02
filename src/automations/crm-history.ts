import { withTransaction, type Queryable } from "../lib/db";
import { isModuleEnabled } from "../lib/modules/settings";
import { listEventParticipants } from "../domains/calendar/events";
import { markIndexed, peopleToIndex, recordAutomaticInteractions, type AutomaticInteraction } from "../domains/crm/interactions";
import { listMailParticipants, ownMailAddresses, type MailParticipants } from "../domains/mail/participants";

/**
 * Automatisation du lot 3 « Historique des échanges » (docs/cahier-des-charges/crm.md).
 *
 * Elle relie TROIS modules sans toucher leurs tables : elle lit les mails et
 * l'agenda par leurs fonctions publiques (adresses seulement, jamais un sujet)
 * et range les échanges dans le CRM.
 *
 * - Passage courant : mails et rendez-vous des 2 derniers jours (rejouer ne
 *   crée rien : un mail ne compte qu'une fois par personne).
 * - Reconstruction : une personne nouvelle, ou dont les adresses ont changé,
 *   reçoit tout son historique (toute l'archive des mails, les rendez-vous de
 *   la fenêtre de l'agenda, soit 90 jours en arrière).
 *
 * Un mail reçu compte pour son expéditeur ; un mail envoyé, pour ses
 * destinataires ; un rendez-vous, pour ses invités (dès qu'il a commencé).
 * Les adresses d'Alex sont écartées : sa propre fiche ne compte pas.
 */
const RECENT_DAYS = 2;
const HISTORY_DAYS = 90;
const PAGE = 2000;

function mailExchanges(mails: MailParticipants[]): AutomaticInteraction[] {
  return mails.flatMap((m): AutomaticInteraction[] => {
    if (m.folder === "sent")
      return m.recipients.length ? [{ sourceItemId: m.mailItemId, kind: "mail_sent", occurredAt: m.at, emails: m.recipients }] : [];
    return m.from ? [{ sourceItemId: m.mailItemId, kind: "mail_received", occurredAt: m.at, emails: [m.from] }] : [];
  });
}

async function meetingExchanges(db: Queryable, from: Date, to: Date): Promise<AutomaticInteraction[]> {
  return (await listEventParticipants(db, from, to)).map((e) => ({
    sourceItemId: e.eventItemId,
    kind: "meeting" as const,
    occurredAt: e.start,
    emails: e.emails,
  }));
}

export type HistoryResult = { recorded: number; rebuilt: number };

export async function updateExchangeHistory(db: Queryable, now = new Date(), options: { dryRun?: boolean } = {}): Promise<HistoryResult> {
  const mailsOn = await isModuleEnabled(db, "mails");
  const agendaOn = await isModuleEnabled(db, "agenda");
  const exclude = new Set(mailsOn ? await ownMailAddresses(db) : []);
  const pending = await peopleToIndex(db);
  if (options.dryRun) {
    const recent = mailsOn
      ? await listMailParticipants(db, { since: new Date(now.getTime() - RECENT_DAYS * 86_400_000), limit: 5000 })
      : [];
    return { recorded: mailExchanges(recent).length, rebuilt: pending.length };
  }

  let recorded = 0;
  // 1. Passage courant.
  const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000);
  if (mailsOn) {
    let after: { at: Date; id: string } | null = null;
    for (;;) {
      const page = await listMailParticipants(db, { since, after, limit: PAGE });
      if (!page.length) break;
      recorded += await withTransaction(db, (client) =>
        recordAutomaticInteractions(client, mailExchanges(page), { excludeEmails: exclude }),
      );
      const last = page[page.length - 1]!;
      after = { at: last.at, id: last.mailItemId };
      if (page.length < PAGE) break;
    }
  }
  if (agendaOn) {
    const meetings = await meetingExchanges(db, since, now);
    recorded += await withTransaction(db, (client) => recordAutomaticInteractions(client, meetings, { excludeEmails: exclude }));
  }

  // 2. Reconstruction pour les personnes nouvelles ou aux adresses changées.
  if (pending.length) {
    const onlyPeople = new Set(pending.map((p) => p.id));
    if (mailsOn) {
      let after: { at: Date; id: string } | null = null;
      for (;;) {
        const page = await listMailParticipants(db, { after, limit: PAGE });
        if (!page.length) break;
        recorded += await withTransaction(db, (client) =>
          recordAutomaticInteractions(client, mailExchanges(page), { onlyPeople, excludeEmails: exclude }),
        );
        const last = page[page.length - 1]!;
        after = { at: last.at, id: last.mailItemId };
        if (page.length < PAGE) break;
      }
    }
    if (agendaOn) {
      const meetings = await meetingExchanges(db, new Date(now.getTime() - HISTORY_DAYS * 86_400_000), now);
      recorded += await withTransaction(db, (client) =>
        recordAutomaticInteractions(client, meetings, { onlyPeople, excludeEmails: exclude }),
      );
    }
    await markIndexed(db, [...onlyPeople], now);
  }
  return { recorded, rebuilt: pending.length };
}
