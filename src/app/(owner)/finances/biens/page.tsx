import { AddMenu } from "@/components/add-menu";
import Link from "@/components/link";
import { Empty, Panel, Tag } from "@/components/hud";
import { PropertyForm } from "@/components/finances/property-forms";
import { formatCents } from "@/domains/finances/format";
import { propertyBook, type PropertyEntry } from "@/domains/finances/properties";
import { openIssueCounts } from "@/domains/finances/property-issues";
import { missingRents, ofMonth, shiftMonth } from "@/domains/finances/property-ledger-format";
import { listMovements, listRules } from "@/domains/finances/property-ledger";
import {
  addressLine,
  formatYield,
  portfolio,
  PROPERTY_KINDS,
  PROPERTY_ROLES,
  PROPERTY_STAGES,
  propertyRemarks,
  REGIONS,
  shareOf,
} from "@/domains/finances/property-format";
import { PEB_CLASSES, regionRemarks } from "@/domains/finances/property-region";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Biens immobiliers" };

const options = (labels: Record<string, string>) => Object.entries(labels).map(([id, label]) => ({ id, label }));

/** Ce qu'un bien pèse sur une année, en une ligne, selon ce qu'Alex est pour lui. */
function yearLine({ property, figures }: PropertyEntry): string {
  if (property.role === "tenant") return `Me coûte ${formatCents(-figures.netCents)} par an`;
  if (property.usedByMe && figures.rentCents === 0) return `Me coûte ${formatCents(figures.chargesCents)} par an`;
  const net = `${formatCents(figures.netCents)} net par an`;
  return figures.rentEstimated ? `${net} (loyer attendu, pas encore reçu)` : net;
}

/**
 * Finances › Biens immobiliers (ADR 0068) : les logements qu'Alex possède, loue
 * ou étudie. En tête, le total des biens en cours à sa part ; un projet n'entre
 * dans aucun total.
 */
export default async function PropertiesPage() {
  await requireOwnerPage();
  const today = localDate();
  // Six mois de mouvements suffisent à la question « loyer reçu ? » (ADR 0071).
  const [book, openIssues, movements, rules] = await Promise.all([
    propertyBook(getPool(), today),
    openIssueCounts(getPool()),
    listMovements(getPool(), `${shiftMonth(today.slice(0, 7), -5)}-01`, today),
    listRules(getPool()),
  ]);
  const unpaidOf = (entry: PropertyEntry) => {
    const { property } = entry;
    if (property.role !== "owner" || property.stage !== "actif") return [];
    const own = movements.filter((m) => m.propertyId === property.id);
    const tracked = rules.some((r) => r.propertyId === property.id) || own.some((m) => m.amountCents > 0);
    return tracked ? missingRents(entry.leases, own, today) : [];
  };
  const totals = portfolio(book);
  const hasActive = totals.owned + totals.rented > 0;
  const projects = book.filter((e) => e.property.stage === "projet" && e.property.role === "owner");

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <p className="mono tiny muted">
            <Link href="/finances">Finances</Link> / Biens immobiliers
          </p>
          <h1 className="page-title">Biens immobiliers</h1>
          <p className="page-intro">
            Les logements que tu possèdes, que tu loues ou que tu étudies : leurs baux, leurs charges, ce qu&apos;ils rapportent ou coûtent
            sur une année.
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter un bien",
              title: "Ajouter un bien",
              wide: true,
              content: (
                <>
                  <PropertyForm
                    choices={{
                      kinds: options(PROPERTY_KINDS),
                      roles: options(PROPERTY_ROLES),
                      stages: options(PROPERTY_STAGES),
                      regions: options(REGIONS),
                      pebClasses: PEB_CLASSES.map((c) => ({ id: c, label: c })),
                    }}
                  />
                  <p className="tiny muted" style={{ marginTop: 8 }}>
                    Le prix, la surface, les baux et les charges se complètent ensuite sur la fiche du bien.
                  </p>
                </>
              ),
            },
          ]}
        />
      </div>

      {hasActive && (
        <dl className="fin-cards" aria-label="Total des biens en cours">
          {totals.owned > 0 && (
            <>
              <div>
                <dt>Loyers</dt>
                <dd className="mono fin-value">{formatCents(totals.rentCents)}</dd>
                <dd className="fin-note">par an, baux en cours, à ta part</dd>
              </div>
              <div>
                <dt>Charges</dt>
                <dd className="mono fin-value">{formatCents(totals.chargesCents)}</dd>
                <dd className="fin-note">par an, hors charges refacturées</dd>
              </div>
              <div>
                <dt>Net</dt>
                <dd className="mono fin-value">{formatCents(totals.netCents)}</dd>
                <dd className="fin-note">loyers moins charges, avant impôt et prêt</dd>
              </div>
              <div>
                <dt>Valeur</dt>
                <dd className="mono fin-value">{formatCents(totals.valueCents)}</dd>
                <dd className="fin-note">estimation notée, sinon prix d&apos;achat</dd>
              </div>
            </>
          )}
          {totals.rented > 0 && (
            <div>
              <dt>Je paie comme locataire</dt>
              <dd className="mono fin-value">{formatCents(totals.tenantCostCents)}</dd>
              <dd className="fin-note">par an, loyer et charges</dd>
            </div>
          )}
        </dl>
      )}

      <div className="g">
        <Panel id="biens" title="Mes biens" aside={<b>{book.length}</b>} span={12}>
          {book.length === 0 ? (
            <Empty>Aucun bien pour l&apos;instant. Ajoute un logement que tu possèdes, que tu loues, ou un projet que tu étudies.</Empty>
          ) : (
            <ul className="list" style={{ gap: 12 }}>
              {book.map((entry) => {
                const { property, figures } = entry;
                const address = addressLine(property);
                const remarks = [...propertyRemarks(property, entry.leases, today), ...regionRemarks(property, entry.leases, today)];
                return (
                  <li key={property.id} className="row" style={{ flexWrap: "wrap", alignItems: "flex-start", gap: 8 }}>
                    <span style={{ flex: "1 1 280px" }}>
                      <Link href={`/finances/biens/${property.id}`}>
                        <b>{property.name}</b>
                      </Link>
                      <span className="tiny soft">
                        {" "}
                        · {PROPERTY_KINDS[property.kind]} · {PROPERTY_ROLES[property.role].toLowerCase()}
                        {property.sharePct < 100 ? ` (${property.sharePct} %)` : ""}
                      </span>
                      <br />
                      <span className="tiny soft">
                        {address ?? "Adresse non notée"}
                        {property.region ? ` · ${REGIONS[property.region]}` : ""}
                      </span>
                      {(openIssues.get(property.id) ?? 0) > 0 && (
                        <span className="tiny" data-tone="warning" style={{ display: "block" }}>
                          <Link href={`/finances/biens/${property.id}#problemes`}>
                            {openIssues.get(property.id)} problème{openIssues.get(property.id)! > 1 ? "s" : ""} à régler
                          </Link>
                        </span>
                      )}
                      {unpaidOf(entry).map((u) => (
                        <span key={u.month} className="tiny" data-tone="warning" style={{ display: "block" }}>
                          <Link href={`/finances/biens/${property.id}#reel`}>Loyer {ofMonth(u.month)} pas vu en entier</Link>
                        </span>
                      ))}
                      {remarks.map((r) => (
                        <span
                          key={r.text}
                          className="tiny"
                          data-tone={r.tone === "warning" ? "warning" : undefined}
                          style={{ display: "block" }}
                        >
                          {r.text}
                        </span>
                      ))}
                    </span>
                    <span className="cluster">
                      <Tag>{PROPERTY_STAGES[property.stage]}</Tag>
                      {property.usedByMe && <Tag>J&apos;y habite</Tag>}
                    </span>
                    <span className="tiny" style={{ flex: "0 1 260px", textAlign: "right" }}>
                      <span className="mono">{yearLine(entry)}</span>
                      {figures.netYieldPct !== null && (
                        <>
                          <br />
                          <span className="soft">
                            rendement {formatYield(figures.grossYieldPct)} brut, {formatYield(figures.netYieldPct)} net
                          </span>
                        </>
                      )}
                      {property.sharePct < 100 && property.role === "owner" && (
                        <>
                          <br />
                          <span className="soft">ta part : {formatCents(shareOf(figures.netCents, property.sharePct))} par an</span>
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {book.some((e) => e.cash.paymentCents > 0) && (
            <p className="tiny muted" style={{ marginTop: 8 }}>
              Les montants « net par an » sont avant prêt ; la mensualité et ce qui reste par mois sont sur la fiche de chaque bien.
            </p>
          )}
          {totals.projects > 0 && (
            <p className="tiny muted" style={{ marginTop: 8 }}>
              Un bien « à l&apos;étude » n&apos;entre dans aucun total : ses chiffres sont une simulation.
            </p>
          )}
        </Panel>
        {projects.length > 0 && (
          <Panel id="projets" title="Projets à l'étude" aside={<b>{projects.length}</b>} span={12}>
            <div style={{ overflowX: "auto" }}>
              <table className="table">
                <caption className="sr">Comparaison des biens à l&apos;étude dont tu serais propriétaire</caption>
                <thead>
                  <tr>
                    <th scope="col">Projet</th>
                    <th scope="col">Prix et frais</th>
                    <th scope="col">Apport</th>
                    <th scope="col">Mensualité</th>
                    <th scope="col">Loyer par mois</th>
                    <th scope="col">Reste par mois</th>
                    <th scope="col">Rendement net</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map(({ property, figures, cash }) => (
                    <tr key={property.id}>
                      <th scope="row">
                        <Link href={`/finances/biens/${property.id}#simulateur`}>{property.name}</Link>
                      </th>
                      <td className="mono">{figures.investedCents === null ? "—" : formatCents(figures.investedCents)}</td>
                      <td className="mono">
                        {cash.ownFundsCents === null || cash.borrowedCents === 0 ? "—" : formatCents(cash.ownFundsCents)}
                      </td>
                      <td className="mono">{cash.paymentCents > 0 ? formatCents(cash.paymentCents) : "—"}</td>
                      <td className="mono">{figures.rentCents > 0 ? formatCents(Math.round(figures.rentCents / 12)) : "—"}</td>
                      <td className="mono">{figures.rentCents > 0 || cash.paymentCents > 0 ? formatCents(cash.monthlyLeftCents) : "—"}</td>
                      <td className="mono">{formatYield(figures.netYieldPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="tiny muted" style={{ marginTop: 8 }}>
              Des simulations : le loyer est celui que tu attends, le prêt celui que tu as gardé depuis le simulateur. Un tiret : chiffre
              pas encore noté.
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
