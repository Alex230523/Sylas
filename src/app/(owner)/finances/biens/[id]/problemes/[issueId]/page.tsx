import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatDayYear } from "@/components/format";
import { Empty, Panel, Tag } from "@/components/hud";
import { DocumentLink, IssueForm, IssueStatusButton, IssueUpload, RemoveButton, UnlinkButton } from "@/components/finances/property-forms";
import { LinkManager } from "@/components/items/link-manager";
import { CATEGORIES } from "@/domains/documents/format";
import { formatCents } from "@/domains/finances/format";
import { counterpartChoices, propertyDocumentCandidates } from "@/domains/finances/properties";
import { ISSUE_KINDS, ISSUE_PAYERS, ISSUE_STATUSES, issueAgeDays, issueAmount } from "@/domains/finances/property-issue-format";
import { getIssue, issueDocuments } from "@/domains/finances/property-issues";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Problème d'un bien" };

const options = (labels: Record<string, string>) => Object.entries(labels).map(([id, label]) => ({ id, label }));
/** Catégories de Documents proposées pour un dépôt depuis un problème. */
const UPLOAD_CATEGORIES = [
  { id: "autre", label: "Photo ou autre" },
  { id: "facture", label: "Devis ou facture" },
  { id: "administratif", label: "Déclaration, courrier" },
];

/**
 * Un problème ou des travaux sur un bien (ADR 0070) : son état, son coût et qui
 * paie, sa tâche, l'artisan, ses photos et documents, et ses liens vers les
 * mails, les messages et le reste de SYLAS.
 */
export default async function IssuePage({ params }: { params: Promise<{ id: string; issueId: string }> }) {
  await requireOwnerPage();
  const { id, issueId } = await params;
  const pool = getPool();
  const issue = await getIssue(pool, issueId);
  if (!issue || issue.propertyId !== id) notFound();
  const today = localDate();
  const [documents, candidates, contacts, links] = await Promise.all([
    issueDocuments(pool, issueId),
    propertyDocumentCandidates(pool),
    counterpartChoices(pool),
    listLinks(pool, issueId),
  ]);
  const resolved = issue.status === "regle";
  const amount = issueAmount(issue);
  const linked = new Set(documents.map((d) => d.id));
  const categoryLabel = (c: string) => CATEGORIES[c as keyof typeof CATEGORIES] ?? c;
  // Le bien, la tâche, l'artisan et les documents ont déjà leur place sur la page : « Liens » montre le reste.
  const shown = new Set([issue.propertyId, issue.taskId, issue.contactId].filter(Boolean));
  const otherLinks = links.filter((l) => !shown.has(l.item.id) && l.item.kind !== "document");

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/finances">Finances</Link> / <Link href="/finances/biens">Biens immobiliers</Link> /{" "}
          <Link href={`/finances/biens/${id}#problemes`}>{issue.propertyName}</Link>
        </p>
        <h1 className="page-title detail-title">{issue.title}</h1>
        <p className="soft">
          {ISSUE_KINDS[issue.kind]} · depuis le {formatDayYear(issue.openedOn)}
          {resolved && issue.resolvedOn
            ? ` · réglé le ${formatDayYear(issue.resolvedOn)}`
            : issueAgeDays(issue, today) > 0
              ? ` · ${issueAgeDays(issue, today)} jour${issueAgeDays(issue, today) > 1 ? "s" : ""}`
              : ""}
        </p>
        <div className="cluster" style={{ marginTop: 6 }}>
          <Tag tone={resolved ? "ok" : "warning"}>{ISSUE_STATUSES[issue.status]}</Tag>
          <IssueStatusButton issueId={issueId} resolved={resolved} />
        </div>
      </div>

      <dl className="fin-cards" aria-label="Coût et suivi">
        <div>
          <dt>{amount && !amount.estimated ? "Coût final" : "Devis"}</dt>
          <dd className="mono fin-value">{amount ? formatCents(amount.cents) : "—"}</dd>
          <dd className="fin-note">
            {amount === null
              ? "aucun montant noté"
              : amount.estimated
                ? "devis reçu, coût final pas encore noté"
                : issue.quoteCents !== null
                  ? `devis de ${formatCents(issue.quoteCents)}`
                  : "sans devis noté"}
          </dd>
        </div>
        <div>
          <dt>Qui paie</dt>
          <dd className="fin-value">{issue.payer ? ISSUE_PAYERS[issue.payer] : "—"}</dd>
          <dd className="fin-note">{issue.payer ? "noté par toi" : "pas encore décidé : compté à ta charge en attendant"}</dd>
        </div>
        <div>
          <dt>Tâche</dt>
          <dd className="fin-value">
            {issue.taskId ? <Link href={`/taches/${issue.taskId}`}>{issue.taskClosed ? "Terminée" : "À faire"}</Link> : "—"}
          </dd>
          <dd className="fin-note">
            {!issue.taskId
              ? "aucune tâche liée"
              : issue.taskClosed && !resolved
                ? "la tâche est terminée, mais le problème n'est pas noté réglé"
                : "se termine quand le problème est réglé"}
          </dd>
        </div>
        <div>
          <dt>Artisan</dt>
          <dd className="fin-value">
            {issue.contactId ? (
              <Link
                href={issue.contactKind === "organization" ? `/contacts/organisations/${issue.contactId}` : `/contacts/${issue.contactId}`}
              >
                {issue.contactName}
              </Link>
            ) : (
              "—"
            )}
          </dd>
          <dd className="fin-note">{issue.contactId ? "sa fiche montre ce problème" : "choisis une fiche des Contacts"}</dd>
        </div>
      </dl>

      <div className="g">
        <Panel id="suivi" title="Suivi" span={12}>
          <IssueForm
            propertyId={id}
            issue={issue}
            choices={{ kinds: options(ISSUE_KINDS), statuses: options(ISSUE_STATUSES), payers: options(ISSUE_PAYERS), contacts }}
          />
        </Panel>

        <Panel id="documents" title="Photos et documents" aside={<b>{documents.length}</b>} span={6}>
          {documents.length === 0 ? (
            <Empty>Aucune photo ni document : dépose une photo du dégât, le devis, la facture.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {documents.map((d) => (
                <li key={d.id} className="row">
                  <span>
                    <Link href={`/documents/${d.id}`}>{d.title}</Link>
                    <span className="tiny soft"> · {d.mimeType?.startsWith("image/") ? "photo" : categoryLabel(d.category)}</span>
                  </span>
                  <UnlinkButton linkId={d.linkId} label={d.title} />
                </li>
              ))}
            </ul>
          )}
          <IssueUpload issueId={issueId} categories={UPLOAD_CATEGORIES} />
          <DocumentLink
            propertyId={issueId}
            options={candidates
              .filter((c) => !linked.has(c.id))
              .map((c) => ({ id: c.id, label: `${c.title} (${categoryLabel(c.category)})` }))}
          />
          <p className="tiny muted">
            Un dépôt demande une connexion récente : le fichier va dans le coffre chiffré de Documents, il n&apos;est pas copié ici.
          </p>
        </Panel>

        <Panel id="liens" title="Échanges et liens" aside={<b>{otherLinks.length}</b>} span={6}>
          <p className="tiny muted">Relie ici le mail de l&apos;artisan, un message, un rendez-vous, une transaction.</p>
          <LinkManager
            itemId={issueId}
            links={otherLinks.map((l) => ({ linkId: l.linkId, label: l.label, item: l.item }))}
            relations={RELATION_IDS.map((r) => ({ id: r, label: RELATIONS[r].label }))}
          />
        </Panel>

        <Panel id="actions" title="Actions" span={12}>
          <RemoveButton
            path={`/api/finances/problemes-biens/${issueId}`}
            label="Retirer ce problème"
            confirm="Retirer ce problème ? Sa tâche encore ouverte sera annulée ; ses documents restent dans Documents."
            then={`/finances/biens/${id}#problemes`}
          />
        </Panel>
      </div>
    </div>
  );
}
