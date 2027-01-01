import Link from "@/components/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { AddMenu, DialogButton } from "@/components/add-menu";
import { formatDay, formatDayYear } from "@/components/format";
import { Empty, Panel, Tag } from "@/components/hud";
import {
  ChargeForm,
  DocumentLink,
  IssueForm,
  LeaseForm,
  LoanForm,
  MovementForm,
  PropertyForm,
  RemoveButton,
  RuleForm,
  TransactionLink,
  UnlinkButton,
  type LeaseChoices,
} from "@/components/finances/property-forms";
import { PurchaseSimulator } from "@/components/finances/purchase-simulator";
import { IndexationCalculator } from "@/components/finances/indexation-calculator";
import { LinkManager } from "@/components/items/link-manager";
import { CATEGORIES } from "@/domains/documents/format";
import { formatCents, formatSignedCents } from "@/domains/finances/format";
import {
  counterpartChoices,
  getProperty,
  listCharges,
  listLeases,
  listLoans,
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
import { ISSUE_KINDS, ISSUE_PAYERS, ISSUE_STATUSES, issueAmount, issueTotals } from "@/domains/finances/property-issue-format";
import { listIssues } from "@/domains/finances/property-issues";
import {
  ledgerTotals,
  missingRents,
  MOVEMENT_SOURCE_LABELS,
  ofMonth,
  RULE_DIRECTIONS,
  shiftMonth,
} from "@/domains/finances/property-ledger-format";
import { listMovements, listRules, transactionCandidates } from "@/domains/finances/property-ledger";
import { cashFigures, loanSummary } from "@/domains/finances/property-loan";
import {
  indexationConditions,
  indexationFormula,
  indexationMonths,
  isHousingLease,
  isRuledRegion,
  monthLabel,
  PEB_CLASSES,
  regionRemarks,
  RULES_CHECKED_ON,
  SOURCES,
} from "@/domains/finances/property-region";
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
  // Montants réels (ADR 0071) : l'année en cours et la précédente, pour le total de l'année et les loyers récents.
  const year = today.slice(0, 4);
  const ledgerFrom = `${Number(year) - 1}-01-01`;
  const [leases, charges, loans, issues, movements, rules, txCandidates, documents, candidates, contacts, links] = await Promise.all([
    listLeases(pool, id),
    listCharges(pool, id),
    listLoans(pool, id),
    listIssues(pool, id),
    listMovements(pool, ledgerFrom, today, id),
    listRules(pool, id),
    transactionCandidates(pool, id, today),
    propertyDocuments(pool, id),
    propertyDocumentCandidates(pool),
    counterpartChoices(pool),
    listLinks(pool, id),
  ]);
  const figures = yearFigures(property, leases, charges, today);
  const cash = cashFigures(property, figures, loans, today);
  const remarks = [...propertyRemarks(property, leases, today), ...regionRemarks(property, leases, today)];
  // Repères par région (ADR 0072) : Bruxelles et Wallonie seulement.
  const ruled = isRuledRegion(property.region, property.country) ? property.region : null;
  const sources = ruled ? SOURCES[ruled] : null;
  const issueYear = issueTotals(issues, year);
  const real = ledgerTotals(movements, `${year}-01-01`, today);
  const lastYear = ledgerTotals(movements, ledgerFrom, `${Number(year) - 1}-12-31`);
  const thisYear = movements.filter((m) => m.date >= `${year}-01-01`);
  // La question « loyer reçu ? » ne se pose que si le bien est suivi : une règle, ou une entrée déjà vue.
  const tracked = rules.length > 0 || movements.some((m) => m.amountCents > 0 && m.date >= `${shiftMonth(today.slice(0, 7), -5)}-01`);
  const unpaid = property.role === "owner" && property.stage === "actif" && tracked ? missingRents(leases, movements, today) : [];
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
  const otherLinks = links.filter((l) => !(l.relation === "attached_to" && l.item.kind === "document") && l.item.kind !== "property_issue");

  // Pour un projet, on essaie d'abord des chiffres : le simulateur et le prêt passent avant la fiche.
  const project = property.stage === "projet";
  const loanPanel = (
    <Panel id="pret" title="Prêt" aside={loans.length ? <b>{formatCents(cash.outstandingCents)}</b> : undefined} span={12}>
      {loans.length === 0 ? (
        <Empty>Aucun prêt noté. Essaie des chiffres dans le simulateur, ou note le prêt signé.</Empty>
      ) : (
        <ul className="list" style={{ gap: 8 }}>
          {loans.map((loan) => {
            const sum = loanSummary(loan, today);
            return (
              <li key={loan.id} className="stack" style={{ gap: 4 }}>
                <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <span>
                    {loan.label}
                    <span className="tiny soft">
                      {" "}
                      · {formatCents(loan.principalCents)} à {loan.ratePct.toLocaleString("fr-BE")} % sur{" "}
                      {(loan.months / 12).toLocaleString("fr-BE", { maximumFractionDigits: 1 })} ans ·{" "}
                      {loan.firstPaymentOn
                        ? `${sum.paymentsMade} mensualité${sum.paymentsMade > 1 ? "s" : ""} sur ${loan.months}, reste dû ${formatCents(sum.outstandingCents)}`
                        : "pas commencé"}
                      {" · "}
                      {formatCents(sum.interestCents)} d&apos;intérêts en tout
                    </span>
                  </span>
                  <span className="mono tiny">{formatCents(sum.paymentCents)} / mois</span>
                </div>
                <details>
                  <summary className="tiny" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
                    Modifier ou retirer<span className="sr"> le prêt {loan.label}</span>
                  </summary>
                  <div className="stack" style={{ marginTop: 8 }}>
                    <LoanForm propertyId={id} loan={loan} />
                    <div>
                      <RemoveButton
                        path={`/api/finances/prets-biens/${loan.id}`}
                        label="Retirer ce prêt"
                        confirm={`Retirer le prêt « ${loan.label} » ?`}
                      />
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {cash.ownFundsCents !== null && loans.length > 0 && (
        <p className="tiny soft" style={{ marginTop: 8 }}>
          Apport : {formatCents(cash.ownFundsCents)} (prix et frais, moins {formatCents(cash.borrowedCents)} empruntés).
        </p>
      )}
      <p className="tiny muted">
        Mensualité constante à taux fixe, calculée ici : l&apos;offre de la banque fait foi (assurances, frais, taux variable).
      </p>
    </Panel>
  );
  const simulatorPanel = (
    <Panel id="simulateur" title="Simulateur d'achat" span={12}>
      <PurchaseSimulator
        // Le simulateur repart de la fiche quand son prix ou ses frais changent ; sinon il garde les essais en cours.
        key={`${property.priceCents}-${property.feesCents}`}
        propertyId={id}
        loanId={loans.length === 1 ? loans[0]!.id : null}
        canSave={loans.length <= 1}
        project={project}
        start={{
          price: property.priceCents === null ? null : property.priceCents / 100,
          fees: property.feesCents === null ? null : property.feesCents / 100,
          ownFunds: cash.ownFundsCents === null ? null : Math.max(0, cash.ownFundsCents) / 100,
          ratePct: loans[0]?.ratePct ?? null,
          years: loans[0] ? loans[0].months / 12 : null,
          rent: figures.rentCents > 0 ? figures.rentCents / 1200 : null,
          chargesYear: figures.chargesCents / 100,
        }}
      />
    </Panel>
  );
  const financing = owner ? (
    <>
      {project ? simulatorPanel : loanPanel}
      {project ? loanPanel : simulatorPanel}
    </>
  ) : null;

  // La fiche en clair : seulement ce qui est noté. Le formulaire s'ouvre par « Modifier la fiche ».
  const facts = (
    [
      ["Surface", property.surfaceM2 !== null ? `${property.surfaceM2} m²` : null],
      ["Chambres", property.bedrooms !== null ? String(property.bedrooms) : null],
      ["Construit en", property.builtYear !== null ? String(property.builtYear) : null],
      ["Acquis le", property.acquiredOn ? formatDayYear(property.acquiredOn) : null],
      [project ? "Prix demandé" : "Prix d'achat", property.priceCents !== null ? formatCents(property.priceCents) : null],
      ["Frais d'achat", property.feesCents !== null ? formatCents(property.feesCents) : null],
      [
        "Valeur estimée",
        property.valueCents !== null
          ? `${formatCents(property.valueCents)}${property.valuedOn ? ` (au ${formatDayYear(property.valuedOn)})` : ""}`
          : null,
      ],
      ["Loyer attendu", property.expectedRentCents !== null ? `${formatCents(property.expectedRentCents)} / mois` : null],
      [
        "Certificat PEB",
        property.pebClass
          ? `${property.pebClass}${property.pebValidUntil ? `, valable jusqu'au ${formatDayYear(property.pebValidUntil)}` : ""}`
          : null,
      ],
      ["Revenu cadastral", property.cadastralIncomeCents !== null ? formatCents(property.cadastralIncomeCents) : null],
    ] as [string, string | null][]
  ).filter((fact): fact is [string, string] => fact[1] !== null);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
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
            {property.pebClass && <Tag>PEB {property.pebClass}</Tag>}
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter-bail",
              label: "Un bail",
              title: "Ajouter un bail",
              wide: true,
              content: <LeaseForm propertyId={id} other={other} choices={leaseChoices} />,
            },
            {
              id: "ajouter-charge",
              label: "Une charge",
              title: "Ajouter une charge",
              wide: true,
              content: <ChargeForm propertyId={id} categories={chargeCategories} periods={options(PERIODS)} owner={owner} />,
            },
            ...(owner
              ? [{ id: "ajouter-pret", label: "Un prêt", title: "Ajouter un prêt", wide: true, content: <LoanForm propertyId={id} /> }]
              : []),
            {
              id: "ajouter-mouvement",
              label: "Un mouvement à la main",
              title: "Saisir un mouvement à la main",
              wide: true,
              content: <MovementForm propertyId={id} today={today} />,
            },
            {
              id: "ajouter-probleme",
              label: "Un problème ou des travaux",
              title: "Noter un problème",
              wide: true,
              content: (
                <IssueForm
                  propertyId={id}
                  choices={{ kinds: options(ISSUE_KINDS), statuses: options(ISSUE_STATUSES), payers: options(ISSUE_PAYERS), contacts }}
                />
              ),
            },
          ]}
        />
      </div>

      {remarks.map((r) => (
        <p key={r.text} className="alert" data-tone={r.tone}>
          {r.text}
        </p>
      ))}

      {unpaid.map((u) => (
        <p key={u.month} className="alert" data-tone="warning">
          Loyer {ofMonth(u.month)} (attendu le {formatDay(u.dueOn)}) : {formatCents(u.receivedCents)} vus sur {formatCents(u.expectedCents)}
          . Reçu ailleurs ? Rattache la transaction <a href="#reel">plus bas</a>, ou saisis le mouvement avec « + Ajouter ».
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
            {loans.length > 0 && (
              <>
                <div>
                  <dt>Mensualité</dt>
                  <dd className="mono fin-value">{formatCents(cash.paymentCents)}</dd>
                  <dd className="fin-note">par mois ; reste dû {formatCents(cash.outstandingCents)}</dd>
                </div>
                <div>
                  <dt>{cash.monthlyLeftCents >= 0 ? "Reste par mois" : "À remettre par mois"}</dt>
                  <dd className="mono fin-value">{formatCents(Math.abs(cash.monthlyLeftCents))}</dd>
                  <dd className="fin-note">
                    net de l&apos;année moins les mensualités
                    {cash.cashYieldPct !== null ? ` ; ${formatYield(cash.cashYieldPct)} sur ton apport` : ""}
                  </dd>
                </div>
              </>
            )}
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
        dans <a href="#reel">Encaissé et payé</a>.
      </p>

      <div className="g">
        {project && financing}
        <Panel id="fiche" title="Fiche" span={12}>
          {facts.length === 0 ? (
            <Empty>Rien de noté sur la fiche : surface, prix, valeur, PEB… « Modifier la fiche » les ajoute.</Empty>
          ) : (
            <dl className="facts">
              {facts.map(([label, value]) => (
                <Fragment key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </Fragment>
              ))}
            </dl>
          )}
          {property.notes && <p className="soft">{property.notes}</p>}
          <div className="cluster" style={{ marginTop: 12 }}>
            <DialogButton label="Modifier la fiche" title="Modifier la fiche" subtitle={property.name} wide>
              <PropertyForm
                property={{ ...property }}
                choices={{
                  kinds: options(PROPERTY_KINDS),
                  roles: options(PROPERTY_ROLES),
                  stages: options(PROPERTY_STAGES),
                  regions: options(REGIONS),
                  pebClasses: PEB_CLASSES.map((c) => ({ id: c, label: c })),
                }}
              />
            </DialogButton>
          </div>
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
                        lease.signedOn ? `signé le ${formatDay(lease.signedOn)}` : null,
                        lease.registeredOn ? `enregistré le ${formatDay(lease.registeredOn)}` : "enregistrement non noté",
                        lease.inventoryOn ? `état des lieux le ${formatDay(lease.inventoryOn)}` : "état des lieux non noté",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {lease.notes && <p className="tiny">{lease.notes}</p>}
                    {ruled &&
                      sources &&
                      state === "running" &&
                      isHousingLease(lease.kind) &&
                      (() => {
                        const months = indexationMonths(lease, today);
                        const formula = indexationFormula(ruled, lease.startsOn, property.pebClass);
                        const checks = indexationConditions(ruled, lease, property, today);
                        const blocked =
                          formula === "bruxelles_correction"
                            ? "Bail entré en vigueur avant le 14 octobre 2022 et PEB E, F ou G : ce résultat doit encore être multiplié par un facteur de correction. Le montant ci-dessus est un plafond, pas le loyer légal."
                            : formula === "wallonie_adaptee"
                              ? "Bail commencé avant le 1er novembre 2022 et PEB autre que A, B ou C : le loyer et l'indice de départ sont adaptés. Le montant ci-dessus est un plafond, pas le loyer légal."
                              : formula === "peb_inconnu"
                                ? "Bail ancien et PEB non noté sur la fiche : SYLAS ne sait pas si une formule adaptée s'applique. Note le PEB, ou vérifie avec la page officielle."
                                : months.upcoming
                                  ? `Le premier anniversaire du bail est le ${formatDay(months.anniversary)} : l'indexation ne peut pas être demandée avant.`
                                  : null;
                        return (
                          <details>
                            <summary className="tiny" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
                              Indexation du loyer<span className="sr"> ({who})</span>
                            </summary>
                            <div className="stack" style={{ marginTop: 8, gap: 8 }}>
                              <ul className="tiny" style={{ paddingLeft: 18 }}>
                                {checks.map((c) => (
                                  <li key={c.text}>
                                    {c.ok === true ? "Oui — " : c.ok === false ? "À faire — " : "À vérifier — "}
                                    {c.text}
                                  </li>
                                ))}
                              </ul>
                              <p className="tiny soft">
                                Anniversaire : {formatDay(months.anniversary)}. Indice de départ :{" "}
                                {months.baseMonth ? monthLabel(months.baseMonth) : "note la date de signature pour connaître le mois"}.
                                Nouvel indice : {monthLabel(months.newMonth)}.
                                {lease.lastIndexedOn ? ` Dernière indexation notée : ${formatDay(lease.lastIndexedOn)}.` : ""}
                              </p>
                              <IndexationCalculator
                                leaseId={lease.id}
                                baseRentCents={lease.baseRentCents ?? lease.rentCents}
                                currentRentCents={lease.rentCents}
                                baseIndex={lease.baseIndex}
                                baseMonthLabel={months.baseMonth ? monthLabel(months.baseMonth) : null}
                                newMonthLabel={monthLabel(months.newMonth)}
                                anniversary={months.anniversary}
                                canApply={formula === "standard" && !months.upcoming}
                                blocked={blocked}
                              />
                              <p className="tiny muted">
                                Repères relus le {formatDay(RULES_CHECKED_ON)}, pas un avis juridique :{" "}
                                <a href={formula === "standard" ? sources.indexation : sources.correction} rel="noreferrer" target="_blank">
                                  règles d&apos;indexation ({REGIONS[ruled]})
                                </a>
                                ,{" "}
                                <a href={SOURCES.statbel} rel="noreferrer" target="_blank">
                                  indice santé (Statbel)
                                </a>
                                ,{" "}
                                <a href={SOURCES.calculator} rel="noreferrer" target="_blank">
                                  calculateur de Statbel
                                </a>
                                .
                              </p>
                            </div>
                          </details>
                        );
                      })()}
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
          {sources && leases.length > 0 && (
            <p className="tiny muted" style={{ marginTop: 8 }}>
              Un bail d&apos;habitation s&apos;enregistre dans les deux mois de sa signature, gratuitement, à la charge du bailleur (
              <a href={sources.registration} rel="noreferrer" target="_blank">
                source
              </a>
              ,{" "}
              <a href={SOURCES.myRent} rel="noreferrer" target="_blank">
                MyRent
              </a>
              ).
              {ruled === "bruxelles" ? " À Bruxelles, il s'enregistre auprès du SPF Finances et auprès de la Région." : ""} Repère relu le{" "}
              {formatDay(RULES_CHECKED_ON)}.
            </p>
          )}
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
        </Panel>

        <Panel id="reel" title="Encaissé et payé" aside={<b>{year}</b>} span={12}>
          <dl className="fin-cards" aria-label={`Montants réels de ${year}`}>
            <div>
              <dt>Reçu</dt>
              <dd className="mono fin-value">{formatCents(real.receivedCents)}</dd>
              <dd className="fin-note">depuis le 1er janvier</dd>
            </div>
            <div>
              <dt>Payé</dt>
              <dd className="mono fin-value">{formatCents(real.paidCents)}</dd>
              <dd className="fin-note">depuis le 1er janvier</dd>
            </div>
            <div>
              <dt>Net réel</dt>
              <dd className="mono fin-value">{formatCents(real.netCents)}</dd>
              <dd className="fin-note">
                {lastYear.count > 0 ? `${formatCents(lastYear.netCents)} en ${Number(year) - 1}` : `rien de noté en ${Number(year) - 1}`}
              </dd>
            </div>
          </dl>
          {thisYear.length === 0 ? (
            <Empty>
              Aucun montant réel cette année. Rattache des transactions d&apos;Actual (une par une, ou par une règle), ou saisis ce
              qu&apos;Actual ne voit pas.
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 6, marginTop: 8 }}>
              {thisYear.slice(0, 40).map((m) => (
                <li key={`${m.source}-${m.id}`} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <span>
                    {m.source === "manual" ? m.label : <Link href={`/finances/transactions/${m.id}`}>{m.label}</Link>}
                    <span className="tiny soft">
                      {" "}
                      · {formatDay(m.date)} · {MOVEMENT_SOURCE_LABELS[m.source]}
                    </span>
                  </span>
                  <span className="cluster">
                    <span className="mono tiny">{formatSignedCents(m.amountCents)}</span>
                    {m.source === "manual" && (
                      <RemoveButton path={`/api/finances/mouvements-biens/${m.id}`} label="Retirer" confirm={`Retirer « ${m.label} » ?`} />
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {thisYear.length > 40 && <p className="tiny muted">Les 40 plus récents sur {thisYear.length}.</p>}
          {rules.length > 0 && (
            <>
              <h3 className="tiny muted" style={{ marginTop: 12 }}>
                Règles de rattachement
              </h3>
              <ul className="list" style={{ gap: 6 }}>
                {rules.map((r) => (
                  <li key={r.id} className="row">
                    <span>
                      Le libellé contient « {r.pattern} »<span className="tiny soft"> · {RULE_DIRECTIONS[r.direction].toLowerCase()}</span>
                    </span>
                    <RemoveButton
                      path={`/api/finances/regles-biens/${r.id}`}
                      label="Retirer la règle"
                      confirm={`Retirer la règle « ${r.pattern} » ?`}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
          <details style={{ marginTop: 8 }}>
            <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
              Rattacher une transaction d&apos;Actual
            </summary>
            <div className="stack" style={{ marginTop: 8 }}>
              <TransactionLink
                propertyId={id}
                options={txCandidates.map((t) => ({
                  id: t.id,
                  label: `${formatDay(t.date)} · ${t.label} · ${formatSignedCents(t.amountCents)}`,
                }))}
              />
              <RuleForm propertyId={id} directions={options(RULE_DIRECTIONS)} />
              <p className="tiny muted">
                Une règle compte toutes les transactions dont le libellé contient le texte, passées et à venir, sans rien écrire dans
                Actual. Retirer la règle défait tout. Une transaction rattachée une par une se retire dans « Liens ».
              </p>
            </div>
          </details>
        </Panel>

        <Panel
          id="problemes"
          title="Problèmes et travaux"
          aside={issueYear.open > 0 ? <b>{issueYear.open} à régler</b> : <b>{issues.length}</b>}
          span={12}
        >
          {issues.length === 0 ? (
            <Empty>Aucun problème noté. Une fuite, une panne, un sinistre, des travaux : note-le ici, SYLAS crée la tâche.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {issues.map((issue) => {
                const amount = issueAmount(issue);
                return (
                  <li key={issue.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                    <span>
                      <Link href={`/finances/biens/${id}/problemes/${issue.id}`}>{issue.title}</Link>
                      <span className="tiny soft">
                        {" "}
                        · {ISSUE_KINDS[issue.kind]} · depuis le {formatDay(issue.openedOn)}
                        {issue.contactName ? ` · ${issue.contactName}` : ""}
                        {issue.payer ? ` · payé par : ${ISSUE_PAYERS[issue.payer].toLowerCase()}` : ""}
                      </span>
                    </span>
                    <span className="cluster">
                      <Tag tone={issue.status === "regle" ? "ok" : "warning"}>{ISSUE_STATUSES[issue.status]}</Tag>
                      <span className="mono tiny">
                        {amount ? `${formatCents(amount.cents)}${amount.estimated ? " (devis)" : ""}` : "—"}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {issueYear.mineCents + issueYear.mineQuotedCents + issueYear.othersCents > 0 && (
            <p className="tiny soft" style={{ marginTop: 8 }}>
              En {today.slice(0, 4)} : {formatCents(issueYear.mineCents)} à ta charge
              {issueYear.mineQuotedCents > 0 ? `, plus ${formatCents(issueYear.mineQuotedCents)} de devis en attente` : ""}
              {issueYear.othersCents > 0 ? ` ; ${formatCents(issueYear.othersCents)} pour le locataire, l'assurance ou la copropriété` : ""}
              . Ces montants ne sont pas dans les « charges par an ».
            </p>
          )}
        </Panel>

        {!project && financing}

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
