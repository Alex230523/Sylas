import Link from "next/link";
import { Avatar, Empty, Tag } from "../hud";
import { formatDue } from "../format";
import { FicheButton } from "../today/fiche-dialog";
import type { ConversationRow } from "@/domains/mail/conversations";
import { senderLabel } from "@/domains/mail/message";
import { ConversationActions } from "./conversation-actions";

/**
 * La liste des Mails, une ligne par conversation (V7 M6) : portrait, expéditeur (le destinataire dans
 * Envoyés), repère non lu et heure ; objet et nombre de messages ; début du mail nettoyé ou résumé de l'IA ;
 * projet. Le compte, le trombone et les scores restent dans le lecteur. La ligne ouvre le fil à droite ; ses
 * gestes rapides (Important, Lu / Non lu, Archiver, Aperçu) ne l'ouvrent pas et ne la marquent pas lue.
 */
const timeFormat = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });
const dayFormat = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "Europe/Brussels" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" });

export function conversationTime(date: Date, today: string): string {
  return dayKey.format(date) === today ? timeFormat.format(date) : dayFormat.format(date);
}

export function ConversationList({
  rows,
  today,
  empty,
  selected,
  hrefFor,
  summaries,
}: {
  rows: ConversationRow[];
  today: string;
  empty: string;
  selected: string | null;
  hrefFor: (mailId: string) => string;
  /** « Résumé IA » au lieu de l'extrait ; l'extrait reste affiché quand il n'y a pas de résumé. */
  summaries: boolean;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="conv-list">
      {rows.map((r) => {
        const who = r.folder === "sent" ? `À ${r.to.map((a) => a.name || a.address).join(", ") || "—"}` : senderLabel(r.from);
        const due = r.dueOn ? formatDue(r.dueOn, null, today) : null;
        const preview = summaries && r.summary ? r.summary : r.snippet;
        const current = selected === r.mailId;
        return (
          <li key={r.mailId} className="conv-row" data-unread={r.unread > 0 ? "" : undefined} aria-current={current ? "true" : undefined}>
            <Link className="conv-link" href={hrefFor(r.mailId)} aria-current={current ? "page" : undefined}>
              <Avatar name={who} size={36} />
              <span className="conv-main">
                <span className="conv-line">
                  <span className="conv-from truncate">
                    {r.unread > 0 && <span className="conv-dot" aria-hidden="true" />}
                    {r.unread > 0 && <span className="sr">Non lu · </span>}
                    {who}
                  </span>
                  <time className="mono tiny muted" dateTime={r.receivedAt.toISOString()}>
                    {conversationTime(r.receivedAt, today)}
                  </time>
                </span>
                <span className="conv-line">
                  <span className="conv-subject truncate">{r.subject || "(sans objet)"}</span>
                  {r.messages > 1 && (
                    <span className="conv-count" aria-label={`${r.messages} messages`}>
                      {r.messages}
                    </span>
                  )}
                  {r.starred && (
                    <span className="conv-star" aria-label="Important">
                      ★
                    </span>
                  )}
                </span>
                {preview && (
                  <span className="conv-preview" data-summary={summaries && r.summary ? "" : undefined}>
                    {summaries && r.summary && <span className="sr">Résumé par l&apos;IA : </span>}
                    {preview}
                  </span>
                )}
              </span>
            </Link>
            <div className="conv-extra">
              {r.project && (
                <Tag kind="project" color={r.project.color}>
                  {r.project.label}
                </Tag>
              )}
              {r.knownSender && <span className="known-sender">Contact</span>}
              {due &&
                (r.type === "facture" ? (
                  <FicheButton
                    fiche={`echeance:${r.mailId}`}
                    className="due due-open"
                    tone={due.tone}
                    label={`Échéance ${due.label} : ${r.subject || "(sans objet)"}`}
                  >
                    {due.label}
                  </FicheButton>
                ) : (
                  <span className="due mono tiny" data-tone={due.tone}>
                    {due.label}
                  </span>
                ))}
            </div>
            <div className="conv-hover">
              <ConversationActions
                subject={r.subject || "(sans objet)"}
                latestId={r.mailId}
                starredIds={r.starredIds}
                unreadIds={r.unreadIds}
                inboxIds={r.inboxIds}
                variant="row"
              />
              <FicheButton fiche={`mail:${r.mailId}`} className="btn small icon-btn" label={`Aperçu : ${r.subject || "(sans objet)"}`}>
                <span aria-hidden="true">◱</span>
              </FicheButton>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
