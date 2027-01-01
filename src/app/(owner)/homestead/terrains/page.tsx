import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { AddMenu, DialogButton } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { listingStatuses } from "@/components/homestead/choices";
import { CriteriaForm, ListingForm, ListingRating, RemoveButton } from "@/components/homestead/forms";
import { localDate } from "@/lib/time";
import { formatCents } from "@/domains/finances/format";
import { label, LISTING_STATUSES, RESILIENCE, SETTLEMENTS, surfaceLabel } from "@/domains/homestead/format";
import { getCriteria, listListings } from "@/domains/homestead/land";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Terrains" };

/**
 * Recherche de terrain (lot 7, ADR 0033) : les annonces lues dans les alertes
 * des sites immobiliers (ou saisies), notées sur les critères d'Alex.
 */
export default async function LandPage({ searchParams }: { searchParams: Promise<{ ecartees?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const includeRejected = (await searchParams).ecartees === "1";
  const [criteria, listings] = await Promise.all([getCriteria(pool), listListings(pool, { includeRejected })]);
  const today = localDate();

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Terrains</h1>
          <p className="page-intro">
            Les alertes des sites suivis sont lues par Claude et rangées ici. Note l&apos;isolement, l&apos;accès et le climat après avoir
            regardé : la note sur 100 en tient compte.
          </p>
        </div>
        <AddMenu
          entries={[{ id: "ajouter", label: "Ajouter une annonce", title: "Ajouter une annonce", wide: true, content: <ListingForm /> }]}
        />
      </div>
      <div className="g">
        <Panel id="annonces" title="Annonces" aside={<b>{listings.length}</b>} span={8}>
          <div className="stack">
            <p className="tiny">
              {includeRejected ? (
                <Link href="/homestead/terrains">Masquer les annonces écartées</Link>
              ) : (
                <Link href="/homestead/terrains?ecartees=1">Montrer aussi les annonces écartées</Link>
              )}
            </p>
            {listings.length === 0 ? (
              <Empty>Aucune annonce : règle les sites suivis, ou ajoute une annonce à la main.</Empty>
            ) : (
              <ul className="list" style={{ gap: 16 }}>
                {listings.map((l) => (
                  <li key={l.id} className="stack listing" style={{ gap: 6 }}>
                    <div className="row">
                      <span>
                        {l.url ? (
                          <a href={l.url} rel="noreferrer noopener" target="_blank">
                            {l.title}
                          </a>
                        ) : (
                          l.title
                        )}
                        <span className="tiny muted">
                          {" "}
                          · {l.locality ?? "commune inconnue"} · {surfaceLabel(l.surfaceM2)} ·{" "}
                          {l.priceCents !== null ? formatCents(l.priceCents) : "prix inconnu"}
                        </span>
                      </span>
                      {/* Un aria-label n'est pas permis sur un <span> sans rôle : le texte lu passe par .sr. */}
                      <span className="mono">
                        <span aria-hidden="true">
                          {l.score === null ? "—" : `${l.score}/100`}
                          <span className="tiny muted"> ({l.known}/5)</span>
                        </span>
                        <span className="sr">
                          {l.score === null ? "pas encore de note" : `note ${l.score} sur 100, sur ${l.known} critères`}
                        </span>
                      </span>
                    </div>
                    {(l.country || l.settlement || l.distance || l.resilientTo.length > 0) && (
                      <p className="tiny">
                        {[
                          l.country,
                          l.settlement ? label(SETTLEMENTS, l.settlement) : null,
                          l.distance ? `depuis Bruxelles : ${l.distance}` : null,
                          l.resilientTo.length
                            ? `résiste à : ${l.resilientTo.map((r) => label(RESILIENCE, r).toLowerCase()).join(", ")}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                    <p className="mono tiny muted">
                      {label(LISTING_STATUSES, l.status)} · {l.source === "mail" ? "Alerte" : l.source === "notion" ? "Notion" : "Saisie"} ·{" "}
                      {formatDay(localDate(l.createdAt) <= today ? localDate(l.createdAt) : today)}
                    </p>
                    <ListingRating
                      id={l.id}
                      title={l.title}
                      status={l.status}
                      statuses={listingStatuses}
                      isolation={l.isolation}
                      access={l.access}
                      climate={l.climate}
                      place={{
                        country: l.country,
                        settlement: l.settlement,
                        distance: l.distance,
                        resilientTo: l.resilientTo,
                        settlements: Object.entries(SETTLEMENTS).map(([value, text]) => ({ id: value, label: text })),
                        risks: Object.entries(RESILIENCE).map(([value, text]) => ({ id: value, label: text })),
                      }}
                    />
                    <div>
                      <RemoveButton
                        path={`/api/homestead/terrains/${l.id}`}
                        label={`Retirer « ${l.title} »`}
                        confirm={`Retirer « ${l.title} » ?`}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
        <div className="stack" style={{ gridColumn: "span 4" }}>
          <Panel id="criteres" title="Critères" span={12}>
            <dl className="facts">
              <dt>Prix maximum</dt>
              <dd>{criteria.maxPriceCents === null ? "pas de limite" : formatCents(criteria.maxPriceCents)}</dd>
              <dt>Surface minimum</dt>
              <dd>{criteria.minSurfaceM2 === null ? "pas de minimum" : surfaceLabel(criteria.minSurfaceM2)}</dd>
              <dt>Alertes par mail</dt>
              <dd>{criteria.alertSenders.length ? criteria.alertSenders.join(", ") : "aucun expéditeur suivi"}</dd>
            </dl>
            <div className="cluster">
              <DialogButton label="Modifier les critères" title="Critères des terrains">
                <CriteriaForm
                  maxPrice={criteria.maxPriceCents === null ? null : criteria.maxPriceCents / 100}
                  minSurface={criteria.minSurfaceM2}
                  senders={criteria.alertSenders}
                />
              </DialogButton>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
