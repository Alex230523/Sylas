import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatDateTime, formatDay } from "@/components/format";
import { ContextChip, Panel } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { DeleteDocumentButton, DocumentEditForm } from "@/components/documents/document-forms";
import { LinkManager } from "@/components/items/link-manager";
import { isRecentAuth } from "@/lib/auth/owner";
import { listContexts } from "@/lib/contexts/contexts";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { localDate } from "@/lib/time";
import { DocumentReading } from "@/components/documents/document-reading";
import { CoverageStart } from "@/components/documents/coverage-forms";
import { EmploymentHint } from "@/components/documents/employer-forms";
import { getHint } from "@/domains/documents/employment";
import { extractionPolicy, getCoverage } from "@/domains/documents/coverage";
import { coverageState } from "@/domains/documents/coverage-extract";
import { getDocument, folderNames } from "@/domains/documents/documents";
import { writableAddressBookFor } from "@/domains/crm/address-books";
import { peopleByEmails } from "@/domains/crm/people";
import { documentReadStatus, getDocumentInsight, mayBeRead } from "@/domains/documents/reading";
import { CATEGORIES, expiryLabel, expiryState, formatSize } from "@/domains/documents/format";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Document" };

/**
 * Fiche d'un document : ouvrir le fichier, ce que SYLAS en sait, ce qui lui
 * est propre (catégorie, expiration, rappel, contexte) et ses liens.
 */
export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireOwnerPage();
  const { id } = await params;
  const recent = isRecentAuth(session.sessionCreatedAt);
  const pool = getPool();
  const document = await getDocument(pool, id, recent ? getKeyring() : null);
  if (!document) notFound();
  const [links, contexts, insight, readStatus, coverage, hint, folders, book] = await Promise.all([
    listLinks(pool, id),
    listContexts(pool),
    document.storage === "vault" && recent ? getDocumentInsight(pool, getKeyring(), id) : Promise.resolve(null),
    documentReadStatus(pool, id),
    recent ? getCoverage(pool, getKeyring(), id) : Promise.resolve(null),
    recent ? getHint(pool, getKeyring(), id) : Promise.resolve(null),
    folderNames(pool),
    writableAddressBookFor(pool),
  ]);
  // Une personne citée dont l'adresse est déjà dans une fiche : on propose de relier, pas de créer.
  const knownPeople = insight?.people.length
    ? await peopleByEmails(pool, insight.people.map((p) => p.email).filter(Boolean))
    : new Map<string, string[]>();
  const place =
    insight && (insight.suggestedContextId || insight.suggestedFolder)
      ? {
          contextId: insight.suggestedContextId !== document.contextId ? insight.suggestedContextId : null,
          folder: insight.suggestedFolder !== document.folder ? insight.suggestedFolder : null,
        }
      : null;
  const duplicateOf = hint?.duplicateOf ? await getDocument(pool, hint.duplicateOf, getKeyring()) : undefined;
  const policy = extractionPolicy(document);
  const today = localDate();
  const vault = document.storage === "vault";
  const state = expiryState(document.expiresOn, document.remindDays, today);
  const canOpen = !vault || recent;

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/documents">Documents</Link> / {CATEGORIES[document.category]}
        </p>
        <h1 className="page-title">{document.title}</h1>
        <div className="cluster">
          <span className="chip">{vault ? "Coffre chiffré" : "Paperless"}</span>
          <span className="chip">{CATEGORIES[document.category]}</span>
          {document.contextLabel && <ContextChip label={document.contextLabel} color={document.contextColor} />}
          {document.folder && <span className="chip">Dossier : {document.folder}</span>}
          {document.expiresOn && (
            <span className="due mono" data-tone={state === "expired" ? "late" : state === "soon" ? "today" : undefined}>
              {expiryLabel(document.expiresOn, today)}
            </span>
          )}
        </div>
      </div>

      <div className="g">
        <Panel id="fichier" title="Fichier" span={6}>
          {canOpen ? (
            <div className="stack">
              <div className="cluster">
                <a className="btn primary" href={`/api/documents/${id}/fichier`} target="_blank" rel="noreferrer">
                  Ouvrir
                </a>
                <a className="btn" href={`/api/documents/${id}/fichier?telecharger=1`}>
                  Télécharger
                </a>
                {document.paperless?.url && (
                  <a className="btn" href={document.paperless.url} target="_blank" rel="noreferrer">
                    Ouvrir dans Paperless
                  </a>
                )}
              </div>
              <dl className="facts">
                {vault && document.fileName && (
                  <>
                    <dt>Fichier</dt>
                    <dd className="mono tiny">{document.fileName}</dd>
                  </>
                )}
                {document.sizeBytes && (
                  <>
                    <dt>Taille</dt>
                    <dd>{formatSize(document.sizeBytes)}</dd>
                  </>
                )}
                {document.correspondent && (
                  <>
                    <dt>Correspondant</dt>
                    <dd>{document.correspondent}</dd>
                  </>
                )}
                {document.documentType && (
                  <>
                    <dt>Type (Paperless)</dt>
                    <dd>{document.documentType}</dd>
                  </>
                )}
                {document.tags.length > 0 && (
                  <>
                    <dt>Étiquettes</dt>
                    <dd>{document.tags.join(", ")}</dd>
                  </>
                )}
                <dt>Date</dt>
                <dd>{document.documentDate ? formatDay(document.documentDate) : "—"}</dd>
                <dt>Ajouté</dt>
                <dd className="mono tiny">{formatDateTime(document.createdAt)}</dd>
              </dl>
              {vault && <p className="tiny muted">Chiffré dans la base de SYLAS ; chaque ouverture est notée au journal d&apos;audit.</p>}
            </div>
          ) : (
            <div className="stack">
              <p className="tiny soft">Ce document est dans le coffre : l&apos;ouvrir demande une confirmation de moins de 30 minutes.</p>
              <ReconfirmIdentity />
            </div>
          )}
        </Panel>

        <Panel id="fiche" title="Fiche" span={6}>
          {vault && !recent ? (
            <p className="tiny soft">Reconfirme ton identité pour modifier un document du coffre.</p>
          ) : (
            <DocumentEditForm
              // Une valeur appliquée depuis « Lu par SYLAS » doit se voir dans le formulaire : un menu déroulant ne
              // suit pas sa valeur de départ, et « Enregistrer » renverrait alors l'ancienne. On remonte le formulaire.
              key={[document.category, document.contextId, document.folder, document.documentDate, document.expiresOn].join("|")}
              document={{
                id: document.id,
                storage: document.storage,
                title: document.title,
                category: document.category,
                documentDate: document.documentDate,
                expiresOn: document.expiresOn,
                remindDays: document.remindDays,
                contextId: document.contextId,
                folder: document.folder,
              }}
              contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
              folders={folders}
            />
          )}
          {!vault && (
            <p className="tiny muted" style={{ marginTop: 12 }}>
              Titre, correspondant, type et étiquettes se changent dans Paperless ; SYLAS les relit toutes les 15 minutes.
            </p>
          )}
        </Panel>

        {vault && recent && (
          <Panel id="lecture" title="Lu par SYLAS" span={12}>
            <DocumentReading
              id={document.id}
              reading={
                insight
                  ? {
                      summary: insight.summary,
                      facts: insight.facts,
                      suggestedDocumentDate: insight.suggestedDocumentDate,
                      suggestedExpiresOn: insight.suggestedExpiresOn,
                      suggestedCategory:
                        insight.suggestedCategory && insight.suggestedCategory !== document.category
                          ? { id: insight.suggestedCategory, label: CATEGORIES[insight.suggestedCategory] }
                          : null,
                      suggestedPlace:
                        place && (place.contextId || place.folder)
                          ? {
                              ...place,
                              contextLabel: place.contextId ? (contexts.find((c) => c.id === place.contextId)?.label ?? null) : null,
                            }
                          : null,
                      people: insight.people.map((p) => ({
                        name: p.name,
                        organization: p.organization,
                        email: p.email,
                        phone: p.phone,
                        role: p.role,
                        personId: p.personId ?? knownPeople.get(p.email)?.[0] ?? null,
                        linked: Boolean(p.personId),
                      })),
                      readAt: insight.readAt.toISOString(),
                    }
                  : null
              }
              documentDate={document.documentDate}
              expiresOn={document.expiresOn}
              readable={await mayBeRead(pool, document.category)}
              status={readStatus}
              icloud={book !== null}
            />
          </Panel>
        )}

        <Panel id="couverture" title="Couverture" span={12}>
          {!recent ? (
            <p className="tiny soft">
              Mutuelle, assurance : la fiche de couverture est dans la zone protégée. Reconfirme ton identité pour la voir.
            </p>
          ) : coverage ? (
            <div className="stack">
              <p>
                {coverage.kind === "contract" ? "Contrat" : "Avenant"}
                {coverage.insurer ? ` · ${coverage.insurer}` : ""} · {coverageState(coverage.toCheck, coverage.proposed).toLowerCase()}
              </p>
              <Link className="lnk" href={`/documents/${id}/couverture`}>
                Ouvrir la fiche de couverture →
              </Link>
            </div>
          ) : hint ? (
            <EmploymentHint
              documentId={id}
              status={hint.status}
              mentions={hint.mentions}
              annexes={hint.annexes}
              duplicateOf={duplicateOf ? { id: duplicateOf.id, title: duplicateOf.title } : null}
            />
          ) : (
            <CoverageStart documentId={id} canRead={policy.allowed} refusal={policy.allowed ? null : policy.reason} />
          )}
        </Panel>

        <Panel id="liens" title="Liens" aside={<b>{links.length}</b>} span={vault && recent ? 6 : 12}>
          <LinkManager
            itemId={document.id}
            links={links.map((l) => ({
              linkId: l.linkId,
              label: l.label,
              item: { id: l.item.id, title: l.item.title, kind: l.item.kind, archived: l.item.archived },
            }))}
            relations={RELATION_IDS.filter((r) => r !== "member_of").map((r) => ({ id: r, label: RELATIONS[r].label }))}
          />
        </Panel>

        {vault && recent && (
          <Panel id="effacer" title="Effacer" span={6}>
            <p className="tiny soft" style={{ marginBottom: 12 }}>
              Le fichier et son nom sont effacés de la base ; la fiche reste dans l&apos;historique, sans fichier. Les sauvegardes déjà
              faites le gardent jusqu&apos;à leur expiration.
            </p>
            <DeleteDocumentButton id={document.id} title={document.title} />
          </Panel>
        )}
      </div>
    </div>
  );
}
