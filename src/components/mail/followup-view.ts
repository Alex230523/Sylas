import type { Followup } from "@/domains/mail/followups";
import type { PossibleReply } from "@/domains/mail/followup-elsewhere";
import { senderLabel } from "@/domains/mail/message";
import { localDate } from "@/lib/time";
import { formatDateTime, formatDay } from "../format";
import type { FollowupView, PossibleView } from "./followups";

/** Ce que l'écran montre d'un suivi : des libellés prêts, aucun calcul de date dans le navigateur. */

const OUTCOME = { reply: "réponse reçue par mail", elsewhere: "réponse reçue ailleurs", manual: "clos à la main" } as const;

export function toPossibleView(p: PossibleReply): PossibleView {
  return {
    followupId: p.followupId,
    entryId: p.entryId,
    platform: p.platform,
    person: p.person,
    subject: p.subject || "(sans objet)",
    at: p.at.toISOString(),
    atLabel: formatDateTime(p.at),
    excerpt: p.excerpt,
    words: p.words,
    partial: p.partial,
    mailHref: `/mails?vue=suivis&fil=${p.mailId}`,
    threadHref: `/messages?fil=${p.threadId}`,
  };
}

export function toFollowupView(
  f: Followup,
  options: { today: string; href: string; openMailId?: string; possible?: PossibleReply },
): FollowupView {
  const elapsed = Math.max(0, Math.round((Date.parse(options.today) - Date.parse(localDate(f.sentAt))) / 86_400_000));
  return {
    id: f.id,
    subject: f.subject,
    href: options.href,
    open: options.openMailId === f.mailId,
    project: f.project,
    sentLabel: `le ${formatDay(localDate(f.sentAt))}`,
    elapsed: elapsed === 0 ? "aujourd'hui" : elapsed === 1 ? "hier" : `il y a ${elapsed} jours`,
    dueLabel: f.dueOn && f.state !== "closed" ? (f.dueOn === options.today ? "aujourd'hui" : `le ${formatDay(f.dueOn)}`) : null,
    delayDays: f.delayDays,
    state: f.state,
    outcome: f.state === "closed" && f.outcome ? OUTCOME[f.outcome] : null,
    remaining: f.state === "closed" ? null : f.remaining,
    nudges: f.nudges,
    recipients: f.recipients.map((r) => ({
      address: r.address,
      name: senderLabel({ name: r.name, address: r.address }),
      state: r.state,
      at: r.at && r.state !== "waiting" ? formatDateTime(r.at) : null,
    })),
    possible: options.possible ? toPossibleView(options.possible) : null,
  };
}
