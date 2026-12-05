import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { GenreProposals, PlaceItem, ShelvingProposal } from "@/components/inventory/library-panels";
import { InventoryTabs } from "@/components/notes/tabs";
import { FURNITURE_STYLES, SITES, type Site } from "@/domains/homestead/plan-format";
import { genreCounts, genreProposals } from "@/domains/inventory/genres";
import { libraryView, shelfTargets } from "@/domains/inventory/library";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Bibliothèque" };
export const dynamic = "force-dynamic";

/**
 * Bibliothèque (lot 12, ADR 0039) : où est chaque livre, dans chaque maison.
 * « Chez moi » (aujourd'hui) et « Homestead » (la place prévue) ont chacune
 * leurs meubles, leurs livres rangés et ceux qui restent à ranger. Les genres
 * proposés se valident ici, et SYLAS propose un rangement par genre.
 */
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function LibraryPage({ searchParams }: { searchParams: Search }) {
  await requireOwnerPage();
  const params = await searchParams;
  const site: Site = params.maison === "homestead" ? "homestead" : "home";
  const pool = getPool();
  const [view, targets, proposals, counts] = await Promise.all([
    libraryView(pool, site),
    shelfTargets(pool, site),
    genreProposals(pool),
    genreCounts(pool),
  ]);
  const planHref = site === "home" ? "/maison/plan" : "/homestead/plan";
  const capacity = view.furniture.reduce((n, f) => n + f.capacityMm, 0);
  const used = view.furniture.reduce((n, f) => n + f.usedMm, 0);
  const rooms = [...new Set(view.furniture.map((f) => f.roomName ?? "Sans pièce"))];

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Bibliothèque</h1>
        <p className="page-intro">
          Chaque livre et chaque objet à sa place : meuble, étagère, rang. Range-les chez toi aujourd&apos;hui, et prévois leur place au
          Homestead (le <Link href="/inventaire/demenagement">déménagement</Link> en découle).
        </p>
      </div>
      <InventoryTabs current="/inventaire/bibliotheque" />
      <nav className="tabs" aria-label="Maison">
        {(["home", "homestead"] as const).map((s) => (
          <Link key={s} href={`/inventaire/bibliotheque?maison=${s}`} aria-current={s === site ? "page" : undefined}>
            {SITES[s]}
          </Link>
        ))}
      </nav>

      <div className="g">
        <Panel id="ranges" title="Rangés" aside={<b>{view.placed}</b>} span={4}>
          <p className="tiny muted">
            livre{view.placed > 1 ? "s" : ""}
            {view.placedObjects ? `, et ${view.placedObjects} objet${view.placedObjects > 1 ? "s" : ""}` : ""} · {view.furniture.length}{" "}
            meuble{view.furniture.length > 1 ? "s" : ""}
            {capacity ? ` · ${Math.round((used / capacity) * 100)} % de la place prise` : ""}
          </p>
        </Panel>
        <Panel id="a-ranger-total" title="À ranger" aside={<b>{view.unplaced.length}</b>} span={4}>
          <p className="tiny muted">Livres papier que tu possèdes, sans place {site === "home" ? "chez toi" : "au Homestead"}.</p>
        </Panel>
        <Panel id="genres-total" title="Genres" aside={<b>{counts.withoutGenre}</b>} span={4}>
          <p className="tiny muted">
            livre{counts.withoutGenre > 1 ? "s" : ""} sans genre, dont {counts.proposals} proposition{counts.proposals > 1 ? "s" : ""} à
            valider.
          </p>
        </Panel>
      </div>

      <Panel id="meubles" title="Meubles" span={12}>
        {view.furniture.length === 0 ? (
          <Empty>
            Aucun meuble {site === "home" ? "chez toi" : "au Homestead"} pour l&apos;instant. Dans le <Link href={planHref}>plan 3D</Link>,
            passe en mode « Modifier le plan », choisis une pièce puis « Ajouter un meuble ».
          </Empty>
        ) : (
          <div className="stack">
            {rooms.map((room) => (
              <section key={room} className="stack" style={{ gap: 8 }} aria-label={room}>
                <h3 className="plan-side-sub">{room}</h3>
                <div className="find-grid">
                  {view.furniture
                    .filter((f) => (f.roomName ?? "Sans pièce") === room)
                    .map((f) => {
                      const percent = f.capacityMm ? Math.round((f.usedMm / f.capacityMm) * 100) : 0;
                      return (
                        <article key={f.id} className="panel stack" style={{ gap: 6 }} aria-label={f.name}>
                          <Link className="find-title" href={`/inventaire/bibliotheque/meuble/${f.id}`}>
                            {f.name}
                          </Link>
                          <p className="tiny muted">
                            {FURNITURE_STYLES[f.style].label} · {f.books} livre{f.books > 1 ? "s" : ""}
                            {f.objects ? `, ${f.objects} objet${f.objects > 1 ? "s" : ""}` : ""} · {Math.round(f.w * 100)} ×{" "}
                            {Math.round(f.h * 100)} cm
                          </p>
                          <div className="bar" role="img" aria-label={`${f.name} : rempli à ${percent} %`}>
                            <span style={{ width: `${Math.min(100, percent)}%` }} />
                          </div>
                        </article>
                      );
                    })}
                </div>
              </section>
            ))}
            <p className="tiny">
              <Link href={planHref}>Voir les meubles dans le plan 3D</Link>
            </p>
          </div>
        )}
      </Panel>

      {proposals.length > 0 && (
        <Panel id="genres" title="Genres proposés" aside={<b>{proposals.length}</b>} span={12}>
          <p className="tiny muted">
            D&apos;après Open Library, ou proposés par Claude (titre et auteur seulement). Corrige si besoin, puis valide.
          </p>
          <GenreProposals proposals={proposals} />
        </Panel>
      )}

      {view.furniture.length > 0 && (
        <Panel id="proposer" title="Pré-trier par genre" span={12}>
          <p className="tiny muted">
            SYLAS remplit les étagères genre par genre (par auteur), en commençant par celles qui portent déjà un genre. Rien ne bouge avant
            « Appliquer ».
          </p>
          <ShelvingProposal site={site} furniture={Object.fromEntries(view.furniture.map((f) => [f.id, f.name]))} />
        </Panel>
      )}

      <Panel id="a-ranger" title="À ranger" aside={<b>{view.unplaced.length}</b>} span={12}>
        {view.unplaced.length === 0 ? (
          <Empty>Tous tes livres papier ont leur place ici.</Empty>
        ) : (
          <ul className="list" style={{ gap: 8 }}>
            {view.unplaced.slice(0, 100).map((b) => (
              <li key={b.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                <span style={{ minWidth: 0 }}>
                  <Link href={`/inventaire/livres/${b.id}`}>{b.title}</Link>
                  <span className="tiny muted"> · {b.authors[0] ?? "auteur inconnu"}</span>
                </span>
                {targets.length > 0 && <PlaceItem itemId={b.id} title={b.title} targets={targets} />}
              </li>
            ))}
            {view.unplaced.length > 100 && (
              <li className="tiny muted">Et {view.unplaced.length - 100} autre(s) : le pré-tri les range d&apos;un coup.</li>
            )}
          </ul>
        )}
      </Panel>

      <Panel id="objets-a-ranger" title="Objets à ranger" aside={<b>{view.unplacedObjects.length}</b>} span={12}>
        <p className="tiny muted">
          Une pendule, un vase, une boîte : un objet se pose comme un livre (sa largeur compte). Le pré-tri ne les déplace jamais.
        </p>
        {view.unplacedObjects.length === 0 ? (
          <Empty>Aucun objet sans place ici.</Empty>
        ) : (
          <details>
            <summary>
              Voir les {view.unplacedObjects.length} objet{view.unplacedObjects.length > 1 ? "s" : ""}
            </summary>
            <ul className="list inline-links" style={{ gap: 8, marginTop: 8 }}>
              {view.unplacedObjects.slice(0, 100).map((o) => (
                <li key={o.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <span style={{ minWidth: 0 }}>
                    <Link href={`/inventaire/objets/${o.id}`}>{o.title}</Link>
                    <span className="tiny muted">
                      {" "}
                      · {o.category ?? "sans catégorie"} · {Math.round(o.thicknessMm / 10)} cm{o.estimated ? " (estimé)" : ""}
                      {o.fragile ? " · fragile" : ""}
                    </span>
                  </span>
                  {targets.length > 0 && <PlaceItem itemId={o.id} title={o.title} targets={targets} />}
                </li>
              ))}
              {view.unplacedObjects.length > 100 && (
                <li className="tiny muted">Et {view.unplacedObjects.length - 100} autre(s) : cherche-les dans Objets.</li>
              )}
            </ul>
          </details>
        )}
      </Panel>
    </div>
  );
}
