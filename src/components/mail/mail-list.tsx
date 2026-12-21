import Link from "next/link";
import { Avatar, ContextChip, Empty } from "../hud";
import { formatAgo, formatDue } from "../format";
import { FicheButton } from "../today/fiche-dialog";
import type { MailListItem } from "@/domains/mail/inbox";
import { MAIL_TYPE_LABELS, senderLabel, URGENCY_LABELS } from "@/domains/mail/message";

/**
 * Liste de mails (boîte unifiée, cockpit) : expéditeur, objet, résumé de l'IA,
 * type, urgence, échéance, compte et contexte. Composant serveur, sans état ; l'échéance d'une
 * facture ouvre sa fenêtre (la page doit poser un `FicheHost` qui l'accepte).
 */
export function MailList({
  mails,
  today,
  empty,
  compact = false,
  preview = false,
}: {
  mails: MailListItem[];
  today: string;
  empty: string;
  compact?: boolean;
  /** Un bouton « Aperçu » par mail, qui ouvre sa fenêtre (plan unique 22) : la page pose un `FicheHost` qui l'accepte. */
  preview?: boolean;
}) {
  if (!mails.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="mail-list">
      {mails.map((m) => {
        const due = m.triage.dueOn ? formatDue(m.triage.dueOn, null, today) : null;
        return (
          <li key={m.itemId} className="mail-row" data-unread={m.isRead ? undefined : ""} data-urgency={m.triage.urgency ?? undefined}>
            <Avatar name={senderLabel(m.from)} size={32} />
            <div className="mail-main">
              <p className="mail-from">
                {!m.isRead && <span className="sr">Non lu · </span>}
                {senderLabel(m.from)}
                {m.knownSender && <span className="known-sender">Contact</span>}
                {!compact && <span className="mono tiny muted"> · {m.accountLabel}</span>}
              </p>
              <Link className="mail-subject" href={`/mails/${m.itemId}`}>
                {m.subject || "(sans objet)"}
              </Link>
              {m.summary && <p className="tiny soft mail-summary">{m.summary}</p>}
            </div>
            <div className="mail-meta">
              <span className="mono tiny muted">{formatAgo(m.receivedAt)}</span>
              {m.triage.status === "pending" && <span className="mono tiny muted">tri en attente</span>}
              {m.triage.status === "failed" && <span className="mono tiny warn">tri en échec</span>}
              {m.triage.type && <span className="mono tiny">{MAIL_TYPE_LABELS[m.triage.type]}</span>}
              {m.triage.urgency && m.triage.urgency >= 3 && (
                <span className="mono tiny" data-tone={m.triage.urgency === 4 ? "critical" : "warning"}>
                  {URGENCY_LABELS[m.triage.urgency]!}
                </span>
              )}
              {due &&
                (m.triage.type === "facture" ? (
                  // Une facture à date ouvre sa fenêtre d'échéance (plan unique 21) : montant, communication, « Marquer payée ».
                  <FicheButton
                    fiche={`echeance:${m.itemId}`}
                    className="due due-open"
                    tone={due.tone}
                    label={`Échéance ${due.label} : ${m.subject || "(sans objet)"}`}
                  >
                    {due.label}
                  </FicheButton>
                ) : (
                  <span className="due mono tiny" data-tone={due.tone}>
                    {due.label}
                  </span>
                ))}
              {!compact && m.contextLabel && <ContextChip label={m.contextLabel} color={m.contextColor} />}
              {m.hasAttachments && <span className="mono tiny muted">Pj</span>}
              {preview && (
                <FicheButton fiche={`mail:${m.itemId}`} className="due-open mail-preview" label={`Aperçu : ${m.subject || "(sans objet)"}`}>
                  Aperçu
                </FicheButton>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
