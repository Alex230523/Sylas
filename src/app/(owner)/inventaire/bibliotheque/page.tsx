import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { BookAddButton } from "@/components/inventory/book-add-button";
import { bookFormatOptions, bookStatusOptions } from "@/components/inventory/choices";
import { BookStatusButton } from "@/components/inventory/forms";
import { BOOK_STATUS_IDS, BOOK_STATUSES, type BookStatus } from "@/domains/inventory/format";
import { GenreProposals, PlaceItem, ShelvingProposal } from "@/components/inventory/library-panels";
import { ReadingNow } from "@/components/inventory/reading-now";
import { FURNITURE_STYLES, SITES, type Site } from "@/domains/homestead/plan-format";
import { listBooks } from "@/domains/inventory/books";
import { genreCounts, genreProposals } from "@/domains/inventory/genres";
import { libraryView, shelfTargets } from "@/domains/inventory/library";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { ScrollTabs } from "@/components/scroll-tabs";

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
  // 30/12/2026 (demande d'Alex) : les livres vivent ici. La recherche est en haut, pour les deux maisons.
  const status = BOOK_STATUS_IDS.find((s) => s === params.etat);
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 200) || undefined : undefined;
  const filtered = Boolean(q || status);
  const [books, view, targets, proposals, counts, reading] = await Promise.all([
    listBooks(pool, { status, q }),
    libraryView(pool, site),
    shelfTargets(pool, site),
    genreProposals(pool),
    genreCounts(pool),
    listBooks(pool, { status: "reading" }),
  ]);
  const planHref = site === "home" ? "/maison/plan" : "/homestead/plan";
  const capacity = view.furniture.reduce((n, f) => n + f.capacityMm, 0);
  const used = view.furniture.reduce((n, f) => n + f.usedMm, 0);
  const rooms = [...new Set(view.furniture.map((f) => f.roomName ?? "Sans pièce"))];
  // Une recherche montre ses résultats tout de suite sous la barre ; sans filtre, tous les livres ferment la page.
  const bookList = (
    <Panel
      id="livres"
      title={q ? `Résultats pour « ${q} »` : status ? BOOK_STATUSES[status] : "Tous les livres"}
      aside={<b>{books.length}</b>}
      span={12}
    >
      {books.length === 0 ? (
        <Empty>
          {filtered
            ? "Aucun livre ne correspond."
            : "Pas encore de livre : ajoute le premier avec « + », ou importe ta bibliothèque Notion."}
        </Empty>
      ) : (
        <ul className="shelf">
          {books.map((b) => (
            <li key={b.id}>
              {b.hasCover ? (
                // eslint-disable-next-line @next/next/no-img-element -- image servie par SYLAS, taille fixe
                <img src={`/api/inventaire/livres/${b.id}/couverture`} alt="" width={56} height={84} loading="lazy" />
              ) : (
                <span className="cover-placeholder" aria-hidden="true">
                  {b.title.slice(0, 1)}
                </span>
              )}
              <div className="stack" style={{ gap: 4 }}>
                <Link href={`/inventaire/livres/${b.id}`}>{b.title}</Link>
                <span className="tiny soft">{b.authors.join(", ") || "Auteur inconnu"}</span>
                <span className="mono tiny muted">
                  {BOOK_STATUSES[b.status as BookStatus]}
                  {b.rating ? ` · ${"★".repeat(b.rating)}` : ""}
                  {b.finishedOn ? ` · fini ${formatDay(b.finishedOn)}` : ""}
                  {b.loanedTo ? ` · prêté à ${b.loanedTo}` : ""}
                </span>
                <div className="cluster">
                  {b.status === "to_read" && <BookStatusButton id={b.id} status="reading" label="Je commence" title={b.title} />}
                  {b.status === "reading" && <BookStatusButton id={b.id} status="read" label="Fini" title={b.title} />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  return (
    <div className="stack">
      <div className="cluster" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1 className="page-title">Bibliothèque</h1>
          <p className="page-intro">
            Tes livres, et la place de chacun : meuble, étagère, rang. Range-les chez toi aujourd&apos;hui, et prévois leur place au
            Homestead (le <Link href="/inventaire/demenagement">déménagement</Link> en découle).
          </p>
        </div>
        <BookAddButton statuses={bookStatusOptions} formats={bookFormatOptions} />
      </div>
      <form className="cluster" role="search" aria-label="Chercher un livre" action="/inventaire/bibliotheque">
        {site === "homestead" && <input type="hidden" name="maison" value="homestead" />}
        <label className="field" style={{ flex: "1 1 220px" }}>
          <span>Chercher (titre, auteur, ISBN)</span>
          <input className="input" name="q" type="search" defaultValue={q ?? ""} maxLength={200} />
        </label>
        <label className="field">
          <span>État</span>
          <select className="select" name="etat" defaultValue={status ?? ""}>
            <option value="">Tous</option>
            {BOOK_STATUS_IDS.map((s) => (
              <option key={s} value={s}>
                {BOOK_STATUSES[s]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn">
          Filtrer
        </button>
        {filtered && (
          <Link className="btn" href={`/inventaire/bibliotheque${site === "homestead" ? "?maison=homestead" : ""}`}>
            Tout afficher
          </Link>
        )}
      </form>
      <ScrollTabs label="Maison">
        {(["home", "homestead"] as const).map((s) => (
          <Link key={s} href={`/inventaire/bibliotheque?maison=${s}`} aria-current={s === site ? "page" : undefined}>
            {SITES[s]}
          </Link>
        ))}
      </ScrollTabs>
      {filtered && bookList}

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

      <Panel id="en-cours-de-lecture" title="En cours de lecture" aside={<b>{reading.length}</b>} span={12}>
        <ReadingNow books={reading} />
      </Panel>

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

      <GenreProposals proposals={proposals} />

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
      {!filtered && bookList}
    </div>
  );
}
