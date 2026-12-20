import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { formatDayYear } from "@/components/format";
import { Panel } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import {
  ApplyCoverageEnd,
  ConfirmField,
  CoverageKindSwitch,
  DeleteCoverage,
  EditField,
  LinkAmendment,
  PickCandidate,
  ReanalyzeCoverage,
} from "@/components/documents/coverage-forms";
import { isRecentAuth } from "@/lib/auth/owner";
import { extractionPolicy, getCoverage } from "@/domains/documents/coverage";
import {
  DATE_FIELDS,
  coverageState,
  FIELD_LABELS,
  LIST_FIELDS,
  REASON_LABELS,
  STATUS_LABELS,
  type Citation,
  type FieldName,
  type FieldStatus,
  type ListFieldName,
  type ScalarFieldName,
} from "@/domains/documents/coverage-extract";
import { getDocument } from "@/domains/documents/documents";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Couverture" };

const ORDER: FieldName[] = [
  "insurer",
  "contractNumber",
  "periodStart",
  "periodEnd",
  "guarantees",
  "exclusions",
  "proofs",
  "procedure",
  "deadlines",
];
const TONE: Record<FieldStatus, string | undefined> = { proposed: undefined, confirmed: "ok", manual: "ok", to_check: "warning" };

function Sources({ documentId, citations }: { documentId: string; citations: Citation[] }) {
  if (!citations.length) return null;
  return (
    <ul className="list coverage-sources" aria-label="Sources dans le document">
      {citations.map((c, i) => (
        <li key={i} className="tiny">
          <Link href={`/documents/${documentId}/couverture/page/${c.page}#extrait`}>p. {c.page}</Link> · « {c.excerpt} » ·{" "}
          <a href={`/api/documents/${documentId}/fichier#page=${c.page}`} target="_blank" rel="noreferrer">
            ouvrir le PDF à cette page
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * Fiche de couverture d'un document (plan unique 37), dans la zone protégée :
 * chaque valeur avec son état (proposé, vérifié, saisi, à vérifier), sa page
 * et son extrait. Rien n'est daté tant que la fin n'est pas vérifiée.
 */
export default async function CoveragePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireOwnerPage();
  const { id } = await params;
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return (
      <div className="stack">
        <h1 className="page-title">Couverture</h1>
        <section className="panel" aria-labelledby="zone-protegee">
          <h2 id="zone-protegee" className="lbl">
            <span>Reconfirmer ton identité</span>
          </h2>
          <p className="tiny soft">Une fiche de couverture ne s&apos;affiche qu&apos;après une confirmation de moins de 30 minutes.</p>
          <ReconfirmIdentity />
        </section>
      </div>
    );
  }
  const pool = getPool();
  const keyring = getKeyring();
  const [document, coverage] = await Promise.all([getDocument(pool, id, keyring), getCoverage(pool, keyring, id)]);
  if (!document || !coverage) notFound();
  const canRead = extractionPolicy(document).allowed;
  const end = coverage.fields.periodEnd;
  const endChecked = end.value && (end.status === "confirmed" || end.status === "manual");

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/documents">Documents</Link> / <Link href={`/documents/${id}`}>{document.title}</Link> /{" "}
          <Link href="/documents/couvertures">Couvertures</Link>
        </p>
        <h1 className="page-title">Couverture — {document.title}</h1>
        <div className="cluster" style={{ marginBottom: 8 }}>
          <span className="chip">{coverage.kind === "contract" ? "Contrat" : "Avenant"}</span>
          <span className="chip">
            {coverage.readStatus === "done" ? "Lu sur place" : coverage.readStatus === "unreadable" ? "Illisible" : "Saisi à la main"}
          </span>
          <span className="chip" data-tone={coverage.toCheck ? "warning" : undefined}>
            {coverageState(coverage.toCheck, coverage.proposed)}
          </span>
        </div>
        <p className="page-intro">
          Lu sur cette machine, sans IA ni envoi. Une valeur « proposée » vient du document : relis-la contre sa page avant de dire que
          c&apos;est bien ça.
        </p>
      </div>

      {(coverage.manualReason || coverage.illegiblePages.length > 0 || coverage.duplicates.length > 0) && (
        <section className="panel" aria-labelledby="t-avertissements">
          <h2 id="t-avertissements" className="lbl">
            <span>À savoir</span>
          </h2>
          <div className="stack coverage-alerts">
            {coverage.manualReason && (
              <p className="alert" data-tone="warning">
                Saisie à la main : {coverage.manualReason}.
              </p>
            )}
            {coverage.illegiblePages.length > 0 && coverage.readStatus === "done" && (
              <p className="alert" data-tone="warning">
                {coverage.illegiblePages.length === 1 ? "La page" : "Les pages"} {coverage.illegiblePages.join(", ")} ne se lisent pas (scan
                ?) : ce qu&apos;elles disent n&apos;est pas dans la fiche.
              </p>
            )}
            {coverage.duplicates.map((d) => (
              <p key={d.documentId} className="alert" data-tone="warning">
                {d.reason === "same_file" ? "Même fichier que" : "Même contrat, même date d'effet que"}{" "}
                <Link href={`/documents/${d.documentId}/couverture`}>« {d.title} »</Link> : garde une seule fiche.
              </p>
            ))}
          </div>
        </section>
      )}

      <div className="g">
        <Panel id="valeurs" title="Ce que dit le document" span={12}>
          <dl className="coverage-fields">
            {ORDER.map((name) => {
              const label = FIELD_LABELS[name];
              const isList = (LIST_FIELDS as readonly string[]).includes(name);
              const field = isList ? coverage.fields[name as ListFieldName] : coverage.fields[name as ScalarFieldName];
              const scalar = !isList ? coverage.fields[name as ScalarFieldName] : null;
              const list = isList ? coverage.fields[name as ListFieldName] : null;
              const date = DATE_FIELDS.includes(name as ScalarFieldName);
              return (
                <Fragment key={name}>
                  <dt>
                    {label}
                    <span className="chip coverage-status" data-tone={TONE[field.status]}>
                      {STATUS_LABELS[field.status]}
                      {field.reason ? ` · ${REASON_LABELS[field.reason]}` : ""}
                    </span>
                  </dt>
                  <dd className="stack" style={{ gap: 6 }}>
                    {scalar &&
                      (scalar.value ? (
                        <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{date ? formatDayYear(scalar.value) : scalar.value}</p>
                      ) : (
                        <p className="tiny muted" style={{ margin: 0 }}>
                          —
                        </p>
                      ))}
                    {scalar && <Sources documentId={id} citations={scalar.citations} />}
                    {scalar?.candidates.length ? (
                      <ul className="list" aria-label={`Valeurs lues pour ${label}`}>
                        {scalar.candidates.map((c, i) => (
                          <li key={i} className="stack" style={{ gap: 2 }}>
                            <span className="cluster">
                              <b>{date ? formatDayYear(c.value) : c.value}</b>
                              <PickCandidate documentId={id} field={name} value={c.value} label={`${label} ${c.value}`} />
                            </span>
                            <Sources documentId={id} citations={[c.citation]} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {list &&
                      (list.items.length ? (
                        <ul className="list coverage-items" aria-label={label}>
                          {list.items.map((item, i) => (
                            <li key={i}>
                              <span>{item.text}</span>
                              {item.citation ? (
                                <Sources documentId={id} citations={[item.citation]} />
                              ) : (
                                <span className="tiny muted"> (saisi)</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="tiny muted" style={{ margin: 0 }}>
                          —
                        </p>
                      ))}
                    <div className="cluster">
                      {field.status === "proposed" && <ConfirmField documentId={id} field={name} label={label} />}
                      <EditField
                        documentId={id}
                        field={name}
                        label={label}
                        type={isList ? "list" : date ? "date" : name === "procedure" ? "long" : "text"}
                        value={isList ? list!.items.map((i) => i.text) : scalar!.value}
                      />
                    </div>
                  </dd>
                </Fragment>
              );
            })}
          </dl>
        </Panel>

        {coverage.effective && (
          <Panel id="avec-avenants" title="Avec les avenants" span={12}>
            <p className="tiny soft coverage-note">
              Avenants rattachés :{" "}
              {coverage.amendments.map((a, i) => (
                <Fragment key={a.documentId}>
                  {i > 0 && ", "}
                  <Link href={`/documents/${a.documentId}/couverture`}>{a.title}</Link>
                  {a.effectiveOn ? ` (effet le ${formatDayYear(a.effectiveOn)})` : ""}
                </Fragment>
              ))}
              . Une ligne d&apos;avenant remplace celle du contrat qui porte le même nom.
            </p>
            {(["guarantees", "exclusions"] as const).map((name) => (
              <div key={name} className="stack" style={{ gap: 4 }}>
                <h3 className="tiny">{FIELD_LABELS[name]}</h3>
                <ul className="list coverage-items" aria-label={`${FIELD_LABELS[name]} avec les avenants`}>
                  {coverage.effective![name].map((item, i) => (
                    <li key={i}>
                      {item.text}
                      {item.fromAmendment && <span className="chip">modifié par avenant</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Panel>
        )}

        {coverage.kind === "amendment" && (
          <Panel id="contrat" title="Contrat de cet avenant" span={6}>
            {coverage.base && (
              <p className="coverage-note">
                Rattaché à <Link href={`/documents/${coverage.base.documentId}/couverture`}>{coverage.base.title}</Link>.
              </p>
            )}
            <LinkAmendment
              documentId={id}
              contracts={coverage.contracts}
              current={coverage.baseDocumentId}
              suggestion={coverage.baseSuggestion}
            />
          </Panel>
        )}

        <Panel id="echeance" title="Échéance" span={6}>
          {endChecked ? (
            <ApplyCoverageEnd documentId={id} label={formatDayYear(end.value!)} />
          ) : (
            <p className="tiny soft">
              L&apos;échéance ne se pose qu&apos;une fois la fin de couverture vérifiée ou saisie : jamais sur une supposition.
            </p>
          )}
          {document.expiresOn && <p className="tiny muted">Échéance actuelle du document : {formatDayYear(document.expiresOn)}.</p>}
        </Panel>

        <Panel id="gestes" title="Fiche" span={coverage.kind === "amendment" ? 12 : 6}>
          <div className="cluster">
            {canRead && <ReanalyzeCoverage documentId={id} />}
            <CoverageKindSwitch documentId={id} kind={coverage.kind} />
            <DeleteCoverage documentId={id} />
          </div>
        </Panel>
      </div>
    </div>
  );
}
