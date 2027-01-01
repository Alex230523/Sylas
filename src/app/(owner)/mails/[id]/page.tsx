import Link from "@/components/link";
import { TransformButton } from "@/components/transform/transform-dialog";
import { notFound } from "next/navigation";
import { ContextChip, Panel, LinkButton } from "@/components/hud";
import { formatDateTime } from "@/components/format";
import { MailActions, ReplyPanel, TriageEditor } from "@/components/mail/mail-detail";
import { MailBodyRead } from "@/components/mail/thread-view";
import { AttachmentImport } from "@/components/documents/attachment-import";
import { AddSenderToContacts } from "@/components/crm/sender-contact";
import { PersonCardButton } from "@/components/crm/person-card";
import { classifyTargets } from "@/components/mail/classify-targets";
import { SenderTools } from "@/components/mail/sender-tools";
import { CATEGORY_SECTIONS, listCategories } from "@/domains/mail/categories";
import { senderPanel } from "@/domains/mail/sender-panel";
import { isProjectContext } from "@/lib/contexts/projects";
import { SenderContextForm } from "@/components/mail/sender-context";
import { listContexts } from "@/lib/contexts/contexts";
import { isModuleEnabled } from "@/lib/modules/settings";
import { kindLabel } from "@/lib/items/kinds";
import { listLinks } from "@/lib/items/links";
import { getOpenDraft } from "@/domains/mail/drafts";
import { getMailDetail } from "@/domains/mail/inbox";
import { MAIL_TYPE_LABELS, senderLabel, URGENCY_LABELS } from "@/domains/mail/message";
import { formatAddress } from "@/domains/mail/addresses";
import { getPerson, peopleByEmails } from "@/domains/crm/people";
import { isImportableAttachment } from "@/domains/documents/format";
import { importsForMail } from "@/domains/documents/imports";
import { activePaperlessConnector } from "@/domains/documents/paperless";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Mail" };

const METHOD: Record<string, string> = { ai: "par l'IA", rules: "par une règle (envoi de masse)", owner: "par toi" };

/**
 * Fiche d'un mail : en-tête, tri (corrigeable), corps affiché sans risque,
 * éléments liés (tâche, colis, demande créés par les automatisations) et
 * réponse. Le mail est une donnée non fiable : aucun lien n'est suivi et
 * aucune image distante n'est chargée sans ton accord.
 */
export default async function MailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const mail = await getMailDetail(pool, id);
  if (!mail) notFound();
  const [draft, contexts, links, crmOn, documentsOn, categories, panel] = await Promise.all([
    getOpenDraft(pool, id),
    listContexts(pool),
    listLinks(pool, id),
    isModuleEnabled(pool, "crm"),
    isModuleEnabled(pool, "documents"),
    listCategories(pool),
    senderPanel(pool, id),
  ]);
  const targets = classifyTargets(
    contexts.filter(isProjectContext),
    (Object.keys(CATEGORY_SECTIONS) as (keyof typeof CATEGORY_SECTIONS)[]).map((section) => ({
      id: section,
      label: CATEGORY_SECTIONS[section],
      categories: categories.filter((c) => c.section === section),
    })),
  );
  // Expéditeur dans le CRM (lot 3) : sa fiche, ou « Ajouter aux contacts ».
  const senderAddress = mail.folder !== "sent" ? mail.from?.address.toLowerCase() : undefined;
  const senderIds = crmOn && senderAddress ? ((await peopleByEmails(pool, [senderAddress])).get(senderAddress) ?? []) : [];
  const sender = senderIds[0] ? await getPerson(pool, senderIds[0]) : undefined;
  const [attachmentStates, paperlessId] = documentsOn
    ? await Promise.all([importsForMail(pool, id), activePaperlessConnector(pool)])
    : [new Map<string, never>(), null];
  const t = mail.triage;

  return (
    <div className="stack">
      <div>
        <LinkButton href="/mails" icon="back">
          Mails
        </LinkButton>
        <h1 className="page-title">{mail.subject || "(sans objet)"}</h1>
        <p className="page-intro">
          De{" "}
          <strong>
            {crmOn && mail.from ? (
              <PersonCardButton who={{ email: mail.from.address.toLowerCase() }} name={mail.from.name || mail.from.address}>
                {formatAddress(mail.from)}
              </PersonCardButton>
            ) : mail.from ? (
              formatAddress(mail.from)
            ) : (
              senderLabel(null)
            )}
          </strong>{" "}
          · {formatDateTime(mail.receivedAt)} · {mail.accountLabel}
          {mail.contextLabel && (
            <>
              {" "}
              <ContextChip label={mail.contextLabel} color={mail.contextColor} />
            </>
          )}
        </p>
        {crmOn && senderAddress && (
          <p className="tiny" style={{ marginTop: 4 }}>
            {sender ? (
              <Link className="mail-sender-card" href={`/contacts/${sender.id}`}>
                Fiche CRM : {sender.displayName}
              </Link>
            ) : (
              <AddSenderToContacts name={mail.from?.name ?? null} address={senderAddress} />
            )}
          </p>
        )}
        {(mail.to.length > 0 || mail.cc.length > 0) && (
          <p className="tiny muted">
            À{" "}
            {crmOn
              ? mail.to.map((a, i) => (
                  <span key={a.address + i}>
                    {i > 0 && ", "}
                    <PersonCardButton who={{ email: a.address.toLowerCase() }} name={a.name || a.address}>
                      {formatAddress(a)}
                    </PersonCardButton>
                  </span>
                ))
              : mail.to.map(formatAddress).join(", ")}
            {mail.cc.length > 0 && ` · Copie ${mail.cc.map(formatAddress).join(", ")}`}
          </p>
        )}
      </div>

      <div className="g">
        <Panel id="tri" title="Tri" span={4} aside={t.method ? <span>{METHOD[t.method]}</span> : undefined}>
          {t.status === "done" ? (
            <div className="stack" style={{ gap: 8 }}>
              <p>
                <strong>{t.type ? MAIL_TYPE_LABELS[t.type] : "—"}</strong>
                {t.urgency ? ` · urgence ${URGENCY_LABELS[t.urgency]}` : ""}
                {t.dueOn ? ` · échéance ${t.dueOn}` : ""}
                {t.needsReply ? " · réponse attendue" : ""}
              </p>
              {mail.triageDetail.summary && <p className="soft">{mail.triageDetail.summary}</p>}
              {mail.triageDetail.dueReason && <p className="tiny muted">Échéance : {mail.triageDetail.dueReason}</p>}
            </div>
          ) : (
            <p className="soft">
              {t.status === "pending" && "Tri en attente : l'IA passe dans les minutes qui viennent."}
              {t.status === "failed" && `Tri en échec${mail.triageDetail.lastError ? ` : ${mail.triageDetail.lastError}` : "."}`}
              {t.status === "skipped" && `Pas trié${mail.triageDetail.skipReason ? ` (${mail.triageDetail.skipReason})` : ""}.`}
            </p>
          )}
          <details>
            <summary className="btn small">Corriger le tri</summary>
            <TriageEditor
              id={id}
              type={t.type}
              urgency={t.urgency}
              contextId={mail.contextId}
              dueOn={t.dueOn}
              contexts={contexts.filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }))}
            />
          </details>
        </Panel>

        <Panel id="actions" title="Actions" span={4}>
          <MailActions
            id={id}
            handled={mail.handled}
            inInbox={mail.folder === "inbox" && !mail.removedRemotely}
            canRetriage={(t.status === "failed" || t.status === "skipped") && !mail.triageDetail.correctedAt}
          />
          <TransformButton source={{ type: "mail", id }} />
          {mail.removedRemotely && <p className="tiny muted">Ce mail a été supprimé chez le fournisseur ; SYLAS en garde la copie.</p>}
          {senderAddress && (
            <SenderContextForm
              address={senderAddress}
              current={mail.contextId}
              counts={panel?.all ?? { address: 0, domain: 0 }}
              shared={panel?.sharedDomain ?? false}
              contexts={contexts.filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }))}
            />
          )}
          <SenderTools
            mailId={id}
            spamIds={["sent", "drafts", "trash"].includes(mail.folder) ? [] : [id]}
            inSpam={mail.folder === "spam"}
            canUnsubscribe={Boolean(mail.listUnsubscribe) && mail.folder !== "spam"}
            targets={targets}
          />
        </Panel>

        <Panel id="liens" title="Éléments liés" span={4}>
          {links.length === 0 ? (
            <p className="soft">Rien de lié pour l&apos;instant.</p>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {links.map((l) => (
                <li key={l.linkId}>
                  <span className="mono tiny muted">{l.label} · </span>
                  <Link href={`/elements/${l.item.id}`}>{l.item.title}</Link>
                  <span className="mono tiny muted"> ({kindLabel(l.item.kind)})</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <section className="panel" aria-labelledby="contenu">
        <h2 id="contenu" className="lbl">
          <span>Contenu</span>
          <span>{mail.attachments.length ? `${mail.attachments.length} pièce(s) jointe(s)` : ""}</span>
        </h2>
        <MailBodyRead id={id} isRead={mail.isRead || mail.folder === "sent"} hasHtml={Boolean(mail.bodyHtml)} text={mail.bodyText} />
        {mail.attachments.length > 0 && (
          <ul className="list tiny" style={{ marginTop: 12 }}>
            {mail.attachments
              .filter((a) => !a.inline)
              .map((a) => (
                <li key={a.id} className="stack" style={{ gap: 4 }}>
                  <span>
                    {a.filename} <span className="mono muted">({Math.ceil(a.size / 1024)} ko)</span>{" "}
                    {documentsOn && isImportableAttachment(a) && (
                      <AttachmentImport
                        mailItemId={id}
                        attachmentId={a.id}
                        filename={a.filename}
                        state={attachmentStates.get(a.id) ?? null}
                        paperlessConnected={Boolean(paperlessId)}
                      />
                    )}
                  </span>
                </li>
              ))}
          </ul>
        )}
      </section>

      {mail.folder !== "sent" && (
        <section className="panel" aria-labelledby="reponse">
          <h2 id="reponse" className="lbl">
            <span>Répondre</span>
            <span>depuis {mail.accountAddress}</span>
          </h2>
          <ReplyPanel
            id={id}
            draft={draft ? { status: draft.status, aiGenerated: draft.aiGenerated, lastError: draft.lastError } : null}
            replyAll={mail.to.length + mail.cc.length > 1}
          />
        </section>
      )}
    </div>
  );
}
