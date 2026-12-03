import type { Pool, PoolClient } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { emitEvent } from "../lib/events/events";
import type { ConsumedEvent } from "../lib/events/consume";
import { notify } from "../lib/notifications/notifications";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../ai/gateway";
import { landJsonSchema, landResultSchema, landSystemPrompt, landUserContent } from "../ai/prompts/land-alert";
import { meetingJsonSchema, meetingResultSchema, meetingSystemPrompt, meetingUserContent } from "../ai/prompts/meeting-summary";
import { createProposal } from "../domains/assistant/proposals";
import { htmlToText, stripQuotedReply } from "../domains/mail/html";
import { getMailDetail } from "../domains/mail/inbox";
import { senderLabel } from "../domains/mail/message";
import { memoFailed, pendingMemos, saveMemoSummary } from "../domains/notes/memo";
import { createListing, getCriteria, isAlertSender, pendingLandReads, queueLandRead, recordLandRead } from "../domains/homestead/land";
import { gardenReminders } from "../domains/homestead/plants";
import { GARDEN_ACTIONS } from "../domains/homestead/format";

/**
 * Automatisations du lot 7 « Notes et Homestead » (catalogue : catalog.ts ;
 * câblage : builtin.ts ; ADR 0032 et 0033).
 *
 * Ce qui part chez Claude : le texte d'un mémo vocal (Sonnet, sans outil ; les
 * tâches sont PROPOSÉES), le texte d'une alerte immobilière (Haiku, sans
 * outil). Jamais une note, une citation ni un prix d'Alex. Le calendrier
 * potager ne demande rien à Claude.
 */

/** Une alerte plus ancienne (archive relue au branchement d'une boîte) n'est pas lue. */
export const LAND_ALERT_MAX_AGE_DAYS = 14;

// ── Compte rendu de réunion ──────────────────────────────────────────────

export type MemoRun = { summarized: string[]; proposals: number; failed: number; waiting: number };

export async function summarizeMemos(pool: Pool, ai: AiDeps, actor: Actor, today: string, dryRun: boolean): Promise<MemoRun> {
  const pending = await pendingMemos(pool, 5);
  const run: MemoRun = { summarized: [], proposals: 0, failed: 0, waiting: pending.length };
  if (dryRun) return run;
  run.waiting = 0;
  for (const memo of pending) {
    try {
      const { value } = await callClaudeJson(
        pool,
        ai,
        {
          purpose: "compte-rendu",
          system: meetingSystemPrompt(),
          messages: [
            { role: "user", content: meetingUserContent({ today, title: memo.title, eventTitle: memo.eventTitle, memo: memo.text }) },
          ],
          jsonSchema: meetingJsonSchema(),
          maxTokens: 1500,
          actor,
          itemId: memo.id,
        },
        (raw) => meetingResultSchema.parse(raw),
      );
      if (!(await saveMemoSummary(pool, memo.id, value, actor))) continue;
      run.summarized.push(memo.id);
      // Les tâches sont proposées : Alex les valide (ou non) dans l'Assistant.
      for (const task of value.tasks) {
        await createProposal(
          pool,
          {
            kind: "create_task",
            payload: { title: task.title, dueOn: task.dueOn, notes: `Depuis le mémo « ${memo.title} »`.slice(0, 2000) },
            source: "automation",
          },
          actor,
        );
        run.proposals++;
      }
      await notify(pool, {
        level: "info",
        title: "Compte rendu de réunion prêt",
        source: actor,
        body: value.tasks.length ? `${value.tasks.length} tâche(s) proposée(s) dans l'Assistant.` : "Relis-le dans tes notes.",
        href: `/notes/${memo.id}`,
        itemId: memo.id,
      });
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        run.waiting = pending.length - run.summarized.length - run.failed;
        break;
      }
      if (!(error instanceof AiCallError)) throw error;
      if ((await memoFailed(pool, memo.id)) === "failed") run.failed++;
    }
  }
  return run;
}

// ── Annonces de terrain ──────────────────────────────────────────────────

/** Dans la transaction du moteur : un mail d'un site suivi (récent) est mis en file de lecture. */
export async function queueLandFromEvent(client: PoolClient, event: ConsumedEvent, now: Date): Promise<boolean> {
  if (event.type !== "mail.triaged" || !event.itemId) return false;
  const mail = await getMailDetail(client, event.itemId);
  if (!mail || mail.receivedAt.getTime() < now.getTime() - LAND_ALERT_MAX_AGE_DAYS * 86_400_000) return false;
  const criteria = await getCriteria(client);
  if (!isAlertSender(mail.from?.address, criteria.alertSenders)) return false;
  return queueLandRead(client, event.itemId);
}

export type LandRun = { mails: number; listings: string[]; existing: number; failed: number; waiting: number };

export async function readLandAlerts(pool: Pool, ai: AiDeps, actor: Actor, dryRun: boolean): Promise<LandRun> {
  const pending = await pendingLandReads(pool, 10);
  const run: LandRun = { mails: 0, listings: [], existing: 0, failed: 0, waiting: pending.length };
  if (dryRun) return run;
  run.waiting = 0;
  for (const mailItemId of pending) {
    const mail = await getMailDetail(pool, mailItemId);
    if (!mail) {
      await recordLandRead(pool, mailItemId, { status: "failed", error: "mail introuvable" });
      run.failed++;
      continue;
    }
    const body = mail.bodyHtml ? htmlToText(mail.bodyHtml) : mail.bodyText ? stripQuotedReply(mail.bodyText) : "";
    try {
      const { value } = await callClaudeJson(
        pool,
        ai,
        {
          purpose: "terrains",
          system: landSystemPrompt(),
          messages: [{ role: "user", content: landUserContent({ from: senderLabel(mail.from), subject: mail.subject, body }) }],
          jsonSchema: landJsonSchema(),
          maxTokens: 2000,
          actor,
          itemId: mailItemId,
        },
        (raw) => landResultSchema.parse(raw),
      );
      let created = 0;
      for (const listing of value) {
        const site = mail.from?.address.split("@")[1] ?? null;
        const result = await createListing(
          pool,
          {
            title: listing.title ?? undefined,
            url: listing.url,
            locality: listing.locality,
            price: listing.price,
            surfaceM2: listing.surfaceM2,
            site,
          },
          actor,
          { mailItemId },
        );
        if (result.created) {
          created++;
          run.listings.push(result.id);
        } else run.existing++;
      }
      await recordLandRead(pool, mailItemId, value.length ? { status: "done", listings: created } : { status: "empty" });
      await emitEvent(pool, { type: "homestead.alert_read", actor, itemId: mailItemId, payload: { listings: created } });
      run.mails++;
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        run.waiting = pending.length - run.mails - run.failed;
        break;
      }
      if (!(error instanceof AiCallError)) throw error;
      await recordLandRead(pool, mailItemId, { status: "retry", error: error.message });
      run.failed++;
    }
  }
  if (run.listings.length) {
    await notify(pool, {
      level: "info",
      title: run.listings.length === 1 ? "1 nouvelle annonce de terrain" : `${run.listings.length} nouvelles annonces de terrain`,
      body: "Notées sur tes critères dans Homestead › Terrains.",
      source: actor,
      href: "/homestead/terrains",
    });
  }
  return run;
}

// ── Calendrier potager ───────────────────────────────────────────────────

export async function gardenCalendar(pool: Pool, actor: Actor, today: string, dryRun: boolean) {
  const reminders = await gardenReminders(pool, today, actor, dryRun);
  const created = reminders.filter((r) => r.created);
  if (!dryRun && created.length) {
    await notify(pool, {
      level: "info",
      title: "Calendrier potager du mois",
      source: actor,
      body: created.map((r) => `${GARDEN_ACTIONS[r.action].verb} : ${r.plants.length}`).join(" · "),
      href: "/homestead/potager",
    });
  }
  return { reminders, created };
}
