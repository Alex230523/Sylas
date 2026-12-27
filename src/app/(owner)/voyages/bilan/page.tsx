import Link from "@/components/link";
import { Panel } from "@/components/hud";
import { PrintButton } from "@/components/print-button";
import { MapImageLinks } from "@/components/travel/map-image";
import { ReviewVideoButton } from "@/components/travel/review-video";
import { YearReviewPlayer, YearReviewSettings } from "@/components/travel/year-review";
import { localDate } from "@/lib/time";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { travelNetwork } from "@/domains/travel/network";
import { computeAtlasStats } from "@/domains/travel/stats";
import { buildYearReview, REVIEW_TITLES } from "@/domains/travel/year-review";
import { allTripsSport } from "@/domains/travel/trip-sources";
import { getReviewCustomization, tripPhotoCounts, yearCoverCandidates, yearTripMoney } from "@/domains/travel/year-review-store";
import { immichStatus } from "@/connectors/photos-accounts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Mon année en voyages" };

/**
 * « Mon année en voyages » (atlas, fonction E) : le bilan d'une année,
 * recalculé à chaque lecture, sans modèle d'IA. Version privée par défaut ;
 * l'aperçu de partage retire le budget, les noms des contacts et les liens.
 * Rien n'est publié d'ici : la page ne fait que s'afficher et s'imprimer.
 */
export default async function YearReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ annee?: string; partage?: string; budget?: string }>;
}) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const params = await searchParams;
  const thisYear = Number(today.slice(0, 4));
  const facts = await loadAtlasFacts(pool);
  const known = computeAtlasStats(facts, { today }).years.map((y) => y.year);
  const years = [...new Set([...known, thisYear])].sort((a, b) => b - a);
  const year =
    params.annee && /^\d{4}$/.test(params.annee) && Number(params.annee) >= 1850 ? Number(params.annee) : (known.at(-1) ?? thisYear);
  const shared = params.partage === "1";
  const wantBudget = params.budget === "1" && !shared;
  const [network, photos, custom, money, sport, immich] = await Promise.all([
    // (la dernière entrée dit si les photos peuvent être servies)
    travelNetwork(pool, today),
    tripPhotoCounts(pool),
    getReviewCustomization(pool, year),
    wantBudget ? yearTripMoney(pool, year, today) : Promise.resolve(null),
    // Comme le budget : le sport reste dans la version privée.
    shared ? Promise.resolve(null) : allTripsSport(pool, today),
    immichStatus(pool),
  ]);
  // La couverture est une photo d'Immich servie par une route privée : sans branchement actif, pas de candidats.
  const photosReady = immich.connected && immich.enabled;
  const covers = photosReady && !shared ? await yearCoverCandidates(pool, year, today) : [];
  const review = buildYearReview({ year, today, facts, network, photos, money, sport, covers, custom }, { shared });
  const query = (extra: Record<string, string>) => `/voyages/bilan?${new URLSearchParams({ annee: String(year), ...extra }).toString()}`;
  const all = [
    ...review.sequences.map((s) => ({ id: s.id, title: s.title })),
    ...review.hidden.map((id) => ({ id, title: REVIEW_TITLES[id] })),
  ];

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">{review.title}</h1>
        <p className="page-intro">
          {shared
            ? "Aperçu de partage : sans budget, sans nom de contact, sans lien vers SYLAS. Rien n'est publié : c'est toi qui imprimes ou enregistres."
            : "Version privée. Le bilan se recalcule à chaque ouverture ; tes choix d'ordre, de titre et de conclusion sont gardés."}
          {review.partial && " Historique partiel."}
        </p>
        {review.cover && (
          <figure id="couverture" style={{ margin: "12px 0 0" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- photo d'Immich par une route privée */}
            <img
              src={`/api/voyages/photos/${review.cover.assetId}?taille=apercu`}
              alt={`Photo de couverture : ${review.cover.title}`}
              style={{ width: "100%", maxHeight: 420, objectFit: "cover", borderRadius: 12, display: "block" }}
            />
            <figcaption className="tiny soft">
              Couverture : photo du voyage <Link href={`/voyages/${review.cover.tripId}#photos`}>{review.cover.title}</Link>
              {review.cover.chosen ? "" : " (choix automatique)"}. Elle n&apos;entre jamais dans l&apos;aperçu de partage.
            </figcaption>
          </figure>
        )}
      </div>
      <nav className="cluster no-print" aria-label="Année et version du bilan">
        {years.map((y) =>
          y === year ? (
            <b key={y} aria-current="page">
              {y}
            </b>
          ) : (
            <Link key={y} href={`/voyages/bilan?annee=${y}`}>
              {y}
            </Link>
          ),
        )}
        <span aria-hidden="true">·</span>
        <span className="row" style={{ gap: 6 }}>
          Carte de {year} :
          <MapImageLinks
            href={`/api/voyages/export?format=svg&cadrage=lieux&annee=${year}${shared ? "&partage=1" : ""}`}
            label={`carte de ${year}${shared ? ", expurgée" : ""}`}
          />
        </span>
        <span aria-hidden="true">·</span>
        {shared ? <Link href={query({})}>Version privée</Link> : <Link href={query({ partage: "1" })}>Aperçu de partage</Link>}
        {!shared &&
          (wantBudget ? <Link href={query({})}>Retirer le budget</Link> : <Link href={query({ budget: "1" })}>Ajouter le budget</Link>)}
        <PrintButton label="Imprimer ou enregistrer en PDF" />
        <ReviewVideoButton
          key={`video-${year}-${shared}-${wantBudget}-${review.cover?.assetId ?? ""}`}
          photo={review.cover ? { src: `/api/voyages/photos/${review.cover.assetId}?taille=apercu`, caption: review.cover.title } : null}
          title={review.title}
          year={year}
          sequences={review.sequences}
          mapHref={`/api/voyages/export?format=svg&cadrage=lieux&annee=${year}${shared ? "&partage=1" : ""}`}
        />
      </nav>
      <div className="g">
        <Panel id="lecture" title="Lire" span={12}>
          <YearReviewPlayer key={`${year}-${shared}-${wantBudget}`} title={review.title} sequences={review.sequences} />
        </Panel>
        <Panel id="chiffres" title="Version complète" span={12}>
          {review.sequences.map((sequence) => (
            <section key={sequence.id} id={`sequence-${sequence.id}`} aria-labelledby={`titre-${sequence.id}`} style={{ marginBottom: 16 }}>
              <h3 id={`titre-${sequence.id}`} style={{ margin: "0 0 4px" }}>
                <span className="mono tiny">{sequence.number}</span> {sequence.title}
              </h3>
              {sequence.lines.map((line, index) => (
                <p key={index} style={{ margin: "0 0 4px" }}>
                  {line}
                </p>
              ))}
              {sequence.items.length > 0 && (
                <ul className="list" style={{ gap: 2, columns: "18rem" }}>
                  {sequence.items.map((item, index) => (
                    <li key={index}>
                      {item.href ? <Link href={item.href}>{item.label}</Link> : item.label}
                      {item.detail && <span className="tiny soft"> · {item.detail}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          {review.missing.length > 0 && (
            <p className="tiny soft">
              Séquences absentes : {review.missing.map((m) => `${REVIEW_TITLES[m.id]} (${m.reason})`).join(" ; ")}.
            </p>
          )}
        </Panel>
        {!shared && (
          <Panel id="reglages" title="Régler le bilan" span={7}>
            <YearReviewSettings
              key={`${year}-${all.map((s) => s.id).join()}`}
              year={year}
              sequences={all}
              hidden={review.hidden}
              title={custom?.title ?? null}
              conclusion={custom?.conclusion ?? null}
              covers={covers.map((c) => ({ tripId: c.tripId, title: c.title }))}
              cover={custom?.coverHidden ? "none" : covers.some((c) => c.tripId === custom?.coverTripId) ? custom!.coverTripId! : "auto"}
              coverNote={
                !photosReady
                  ? "Immich n'est pas branché (ou son branchement est suspendu) : pas de photo de couverture."
                  : covers.length === 0
                    ? "Aucun voyage de cette année n'a de photo de couverture."
                    : null
              }
            />
          </Panel>
        )}
        <Panel id="formats" title="Formats disponibles" span={shared ? 12 : 5}>
          <ul className="list" style={{ gap: 4 }}>
            <li>
              <b>PDF</b> : par « Imprimer ou enregistrer en PDF » (version privée ou aperçu de partage, selon ce qui est affiché).
            </li>
            <li>
              <b>Cartes PNG et vidéo</b> : pas encore disponibles.
            </li>
            <li>
              <b>Publication</b> : aucune. SYLAS n&apos;envoie ce bilan nulle part.
            </li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
