import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDay } from "@/components/format";
import { Empty, Panel, Tag } from "@/components/hud";
import {
  ChargeForm,
  DocumentLink,
  LeaseForm,
  PropertyForm,
  RemoveButton,
  UnlinkButton,
  type LeaseChoices,
} from "@/components/finances/property-forms";
import { LinkManager } from "@/components/items/link-manager";
import { CATEGORIES } from "@/domains/documents/format";
import { formatCents } from "@/domains/finances/format";
import {
  counterpartChoices,
  getProperty,
  listCharges,
  listLeases,
  propertyDocumentCandidates,
  propertyDocuments,
} from "@/domains/finances/properties";
import {
  addressLine,
  annualCents,
  CHARGE_CATEGORIES,
  chargeActive,
  CHARGES_KINDS,
  DEPOSIT_KINDS,
  formatYield,
  LEASE_KINDS,
  LEASE_STATE_LABELS,
  leaseState,
  PERIODS,
  PROPERTY_KINDS,
  PROPERTY_ROLES,
  PROPERTY_STAGES,
  propertyRemarks,
  REGIONS,
  shareOf,
  yearFigures,
} from "@/domains/finances/property-format";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Bien immobilier" };

const options = (labels: Record<string, string>) => Object.entries(labels).map(([id, label]) => ({ id, label }));

/**
 * Un bien immobilier (ADR 0068) : sa fiche, ce qu'il rapporte ou coûte sur une
 * année, ses baux avec le contact qui loue, ses charges récurrentes, ses
 * documents et ses liens vers le reste de SYLAS.
 */
export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const property = await getProperty(pool, id);
  if (!property) notFound();
  const today = localDate();
  const [leases, charges, documents, candidates, contacts, links] = await Promise.all([
    listLeases(pool, id),
    listCharges(pool, id),
    propertyDocuments(pool, id),
    propertyDocumentCandidates(pool),
    counterpartChoices(pool),
    listLinks(pool, id),
  ]);
  const figures = yearFigures(property, leases, charges, today);
  const remarks = propertyRemarks(property, leases, today);
  const owner = property.role === "owner";
  const other = owner ? "Locataire" : "Bailleur";
  const address = addressLine(property);
  const linkedDocs = new Set(documents.map((d) => d.id));
  const categoryLabel = (c: string) => CATEGORIES[c as keyof typeof CATEGORIES] ?? c;
  const leaseChoices: LeaseChoices = {
    kinds: options(LEASE_KINDS),
    chargesKinds: options(CHARGES_KINDS),
    depositKinds: options(DEPOSIT_KINDS),
    contacts,
  };
  const chargeCategories = options(CHARGE_CATEGORIES).filter((c) => owner || c.id !== "pret");
  const part = property.sharePct < 100;
  // Les documents et les contacts des baux ont déjà leur panneau : « Liens » montre le reste.
  const otherLinks = links.filter((l) => !(l.relation === "attached_to" && l.item.kind === "document"));

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/finances">Finances</Link> / <Link href="/finances/biens">Biens immobiliers</Link>
        </p>
        <h1 className="page-title detail-title">{property.name}</h1>
        <p className="soft">
          {PROPERTY_KINDS[property.kind]} · {PROPERTY_ROLES[property.role].toLowerCase()}
          {part ? ` à ${property.sharePct} %` : ""} · {address ?? "adresse non notée"}
          {property.region ? ` · ${REGIONS[property.region]}` : ""}
        </p>
        <p className="cluster" style={{ marginTop: 6 }}>
          <Tag>{PROPERTY_STAGES[property.stage]}</Tag>
          {property.usedByMe && <Tag>J&apos;utilise ce logement</Tag>}
        </p>
      </div>

      {remarks.map((r) => (
        <p key={r.text} className="alert" data-tone={r.tone}>
          {r.text}
        </p>
      ))}

      <dl className="fin-cards" aria-label="Sur une année">
        {owner ? (
          <>
            <div>
              <dt>Loyers</dt>
              <dd className="mono fin-value">{formatCents(figures.rentCents)}</dd>
              <dd className="fin-note">
                {figures.rentEstimated
                  ? "par an, d'après le loyer attendu (aucun bail en cours)"
                  : `par an, ${figures.runningLeases} bail${figures.runningLeases > 1 ? "x" : ""} en cours`}
              </dd>
            </div>
            <div>
              <dt>Charges</dt>
              <dd className="mono fin-value">{formatCents(figures.chargesCents)}</dd>
              <dd className="fin-note">
                par an{figures.recoverableCents > 0 ? `, plus ${formatCents(figures.recoverableCents)} refacturés` : ", à ta charge"}
              </dd>
            </div>
            <div>
              <dt>{property.usedByMe && figures.rentCents === 0 ? "Coût" : "Net"}</dt>
              <dd className="mono fin-value">
                {formatCents(property.usedByMe && figures.rentCents === 0 ? figures.chargesCents : figures.netCents)}
              </dd>
              <dd className="fin-note">
                {part ? `ta part : ${formatCents(shareOf(figures.netCents, property.sharePct))} · ` : ""}
                avant impôt et prêt
              </dd>
            </div>
            <div>
              <dt>Rendement</dt>
              <dd className="mono fin-value">{formatYield(figures.netYieldPct)}</dd>
              <dd className="fin-note">
                {figures.investedCents === null
                  ? "note le prix d'achat pour le calculer"
                  : figures.netYieldPct === null
                    ? "un logement que tu utilises ne se juge pas à son rendement"
                    : `net ; ${formatYield(figures.grossYieldPct)} brut, sur ${formatCents(figures.investedCents)}`}
              </dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>Loyer</dt>
              <dd className="mono fin-value">{formatCents(figures.rentCents)}</dd>
              <dd className="fin-note">par an, d&apos;après le bail en cours</dd>
            </div>
            <div>
              <dt>Charges</dt>
              <dd className="mono fin-value">{formatCents(figures.leaseChargesCents + figures.chargesCents)}</dd>
              <dd className="fin-note">par an, celles du bail et les tiennes</dd>
            </div>
            <div>
              <dt>Coût</dt>
              <dd className="mono fin-value">{formatCents(-figures.netCents)}</dd>
              <dd className="fin-note">par an, tout compris</dd>
            </div>
          </>
        )}
      </dl>
      <p className="tiny muted">
        Ces montants ramènent à douze mois les baux en cours et les charges actives notés ici. Ce qui a vraiment été encaissé ou payé se lit
        dans les <Link href="/finances/transactions">transactions</Link>.
      </p>

      <div className="g">
        <Panel id="fiche" title="Fiche" span={12}>
          <PropertyForm
            property={{ ...property }}
            choices={{
              kinds: options(PROPERTY_KINDS),
              roles: options(PROPERTY_ROLES),
              stages: options(PROPERTY_STAGES),
              regions: options(REGIONS),
            }}
          />
          {property.usedByMe && (
            <p className="tiny muted" style={{ marginTop: 8 }}>
              Tu utilises ce logement : ses appareils et son plan sont dans <Link href="/maison">Maison</Link>, ce qu&apos;il contient dans{" "}
              <Link href="/inventaire">Inventaire</Link>.
            </p>
          )}
        </Panel>

        <Panel id="baux" title={owner ? "Baux et locataires" : "Mon bail"} aside={<b>{leases.length}</b>} span={12}>
          {leases.length === 0 ? (
            <Empty>{owner ? "Aucun bail noté : ajoute le contrat et le contact qui loue." : "Aucun bail noté : ajoute ton contrat."}</Empty>
          ) : (
            <ul className="list" style={{ gap: 12 }}>
              {leases.map((lease) => {
                const state = leaseState(lease, today);
                const who = lease.counterpartName ?? `${other} non noté`;
                return (
                  <li key={lease.id} className="stack" style={{ gap: 6 }}>
                    <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                      <span>
                        {lease.counterpartId ? (
                          <Link
                            href={
                              lease.counterpartKind === "organization"
                                ? `/contacts/organisations/${lease.counterpartId}`
                                : `/contacts/${lease.counterpartId}`
                            }
                          >
                            <b>{who}</b>
                          </Link>
                        ) : (
                          <b>{who}</b>
                        )}
                        <span className="tiny soft">
                          {" "}
                          · {LEASE_KINDS[lease.kind]} · depuis le {formatDay(lease.startsOn)}
                          {lease.endedOn
                            ? `, départ le ${formatDay(lease.endedOn)}`
                            : lease.endsOn
                              ? `, terme le ${formatDay(lease.endsOn)}`
                              : ", sans terme"}
                        </span>
                      </span>
                      <span className="cluster">
                        <Tag tone={state === "running" ? "ok" : undefined}>{LEASE_STATE_LABELS[state]}</Tag>
                        <span className="mono tiny">
                          {formatCents(lease.rentCents)} / mois
                          {lease.chargesCents > 0 ? ` + ${formatCents(lease.chargesCents)} de charges` : ""}
                        </span>
                      </span>
                    </div>
                    <p className="tiny soft">
                      {[
                        lease.depositCents !== null
                          ? `garantie ${formatCents(lease.depositCents)}${lease.depositKind ? ` (${DEPOSIT_KINDS[lease.depositKind].toLowerCase()})` : ""}`
                          : null,
                        lease.paymentDay ? `payé le ${lease.paymentDay} du mois` : null,
                        lease.noticeMonths !== null ? `préavis de ${lease.noticeMonths} mois` : null,
                        lease.registeredOn ? `enregistré le ${formatDay(lease.registeredOn)}` : "enregistrement non noté",
                        lease.inventoryOn ? `état des lieux le ${formatDay(lease.inventoryOn)}` : "état des lieux non noté",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {lease.notes && <p className="tiny">{lease.notes}</p>}
                    <details>
                      <summary className="tiny" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
                        Modifier ou retirer ce bail<span className="sr"> ({who})</span>
                      </summary>
                      <div className="stack" style={{ marginTop: 8 }}>
                        <LeaseForm
                          propertyId={id}
                          other={other}
                          choices={leaseChoices}
                          lease={{ ...lease, counterpartName: lease.counterpartId ? null : lease.counterpartName }}
                        />
                        <div>
                          <RemoveButton
                            path={`/api/finances/baux/${lease.id}`}
                            label="Retirer ce bail"
                            confirm="Retirer ce bail ? Pour un départ, note plutôt la date de départ."
                          />
                        </div>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
          {/* Replié dès qu'un bail existe : la page reste courte. */}
          <details open={leases.length === 0} style={{ marginTop: 8 }}>
            <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Ajouter un bail</summary>
            <div style={{ marginTop: 8 }}>
              <LeaseForm propertyId={id} other={other} choices={leaseChoices} />
            </div>
          </details>
        </Panel>

        <Panel id="charges" title="Charges par an" aside={<b>{formatCents(figures.chargesCents + figures.recoverableCents)}</b>} span={12}>
          {charges.length === 0 ? (
            <Empty>Aucune charge notée : précompte, assurance, copropriété, entretien…</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {charges.map((charge) => {
                const active = chargeActive(charge, today);
                return (
                  <li key={charge.id} className="stack" style={{ gap: 4 }}>
                    <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                      <span>
                        {charge.label}
                        <span className="tiny soft">
                          {" "}
                          · {CHARGE_CATEGORIES[charge.category]} · {formatCents(charge.amountCents)} {PERIODS[charge.period]}
                          {charge.recoverable ? " · refacturée au locataire" : ""}
                          {!active ? " · pas en cours" : ""}
                        </span>
                      </span>
                      <span className="mono tiny">{formatCents(annualCents(charge))} / an</span>
                    </div>
                    <details>
                      <summary className="tiny" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
                        Modifier ou retirer<span className="sr"> la charge {charge.label}</span>
                      </summary>
                      <div className="stack" style={{ marginTop: 8 }}>
                        <ChargeForm
                          propertyId={id}
                          charge={charge}
                          categories={chargeCategories}
                          periods={options(PERIODS)}
                          owner={owner}
                        />
                        <div>
                          <RemoveButton
                            path={`/api/finances/charges-biens/${charge.id}`}
                            label="Retirer cette charge"
                            confirm={`Retirer la charge « ${charge.label} » ?`}
                          />
                        </div>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
          <details open={charges.length === 0} style={{ marginTop: 8 }}>
            <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Ajouter une charge</summary>
            <div style={{ marginTop: 8 }}>
              <ChargeForm propertyId={id} categories={chargeCategories} periods={options(PERIODS)} owner={owner} />
            </div>
          </details>
        </Panel>

        <Panel id="documents" title="Contrats et documents" aside={<b>{documents.length}</b>} span={6}>
          {documents.length === 0 ? (
            <Empty>Aucun document relié. Range d&apos;abord le bail ou l&apos;acte dans Documents, puis relie-le ici.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {documents.map((d) => (
                <li key={d.id} className="row">
                  <span>
                    <Link href={`/documents/${d.id}`}>{d.title}</Link>
                    <span className="tiny soft"> · {categoryLabel(d.category)}</span>
                  </span>
                  <UnlinkButton linkId={d.linkId} label={d.title} />
                </li>
              ))}
            </ul>
          )}
          <DocumentLink
            propertyId={id}
            options={candidates
              .filter((c) => !linkedDocs.has(c.id))
              .map((c) => ({ id: c.id, label: `${c.title} (${categoryLabel(c.category)})` }))}
          />
        </Panel>

        <Panel id="liens" title="Liens" aside={<b>{otherLinks.length}</b>} span={6}>
          <p className="tiny muted">
            Relie ce bien à une tâche, un contact (syndic, artisan, notaire), un événement, une transaction, un objet de l&apos;inventaire.
          </p>
          <LinkManager
            itemId={id}
            links={otherLinks.map((l) => ({ linkId: l.linkId, label: l.label, item: l.item }))}
            relations={RELATION_IDS.map((r) => ({ id: r, label: RELATIONS[r].label }))}
          />
        </Panel>

        <Panel id="actions" title="Actions" span={12}>
          <RemoveButton
            path={`/api/finances/biens/${id}`}
            label="Retirer ce bien"
            confirm="Retirer ce bien, ses baux et ses charges ?"
            then="/finances/biens"
          />
        </Panel>
      </div>
    </div>
  );
}
