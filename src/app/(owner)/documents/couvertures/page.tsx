import Link from "@/components/link";
import { formatDayYear } from "@/components/format";
import { Empty } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { isRecentAuth } from "@/lib/auth/owner";
import { listClaims } from "@/domains/documents/claims";
import { listCoverages } from "@/domains/documents/coverage";
import { CLAIM_STATUS_LABELS, TRIGGER_KINDS } from "@/domains/documents/employment-insurance";
import { coverageState } from "@/domains/documents/coverage-extract";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Couvertures" };

/** Les fiches de couverture (mutuelle, assurances), dans la zone protégée (plan unique 37). */
export default async function CoveragesPage() {
  const session = await requireOwnerPage();
  const recent = isRecentAuth(session.sessionCreatedAt);
  const [coverages, claims] = recent
    ? await Promise.all([listCoverages(getPool(), getKeyring()), listClaims(getPool(), getKeyring())])
    : [[], []];
  const titleOf = (id: string) => coverages.find((c) => c.documentId === id)?.title ?? "Document";
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/documents">Documents</Link>
        </p>
        <h1 className="page-title">Couvertures</h1>
        <p className="page-intro">Mutuelle et assurances lues dans leurs contrats. Une fiche se crée depuis le document lui-même.</p>
      </div>
      {!recent ? (
        <section className="panel" aria-labelledby="zone-protegee">
          <h2 id="zone-protegee" className="lbl">
            <span>Reconfirmer ton identité</span>
          </h2>
          <ReconfirmIdentity />
        </section>
      ) : coverages.length === 0 ? (
        <Empty>Aucune fiche de couverture : ouvre un contrat dans Documents, puis « Lire le contrat sur place ».</Empty>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Fiches de couverture">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">Nature</th>
                <th scope="col">Organisme</th>
                <th scope="col">Période</th>
                <th scope="col">État</th>
              </tr>
            </thead>
            <tbody>
              {coverages.map((c) => (
                <tr key={c.documentId}>
                  <td>
                    <Link href={`/documents/${c.documentId}/couverture`}>{c.title}</Link>
                  </td>
                  <td>
                    {c.origin === "employment" ? "Employeur" : c.kind === "contract" ? "Contrat" : "Avenant"}
                    {c.activation !== "active" ? (c.activation === "pending" ? " · à confirmer" : " · terminée") : ""}
                  </td>
                  <td>{c.insurer ?? "—"}</td>
                  <td className="mono tiny">
                    {c.periodStart ? formatDayYear(c.periodStart) : "?"} → {c.periodEnd ? formatDayYear(c.periodEnd) : "?"}
                  </td>
                  <td>{coverageState(c.toCheck, c.proposed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {recent && claims.length > 0 && (
        <section className="panel" aria-labelledby="t-demandes">
          <h2 id="t-demandes" className="lbl">
            <span>Demandes de remboursement</span>
            <span>{claims.length}</span>
          </h2>
          <ul className="list">
            {claims.map((c) => (
              <li key={c.id} className="cluster">
                <Link href={`/documents/${c.coverageDocumentId}/couverture#demandes`}>
                  {TRIGGER_KINDS[c.triggerKind]} du {formatDayYear(c.triggerOn)}
                </Link>
                <span className="chip">{CLAIM_STATUS_LABELS[c.status]}</span>
                <span className="tiny muted">
                  {titleOf(c.coverageDocumentId)} · {c.deadlineOn ? `avant le ${formatDayYear(c.deadlineOn)}` : "échéance inconnue"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
