import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { localDate } from "@/lib/time";
import { listDocuments } from "@/domains/documents/documents";
import { formatCents } from "@/domains/finances/format";
import { bookCounts, listBooks } from "@/domains/inventory/books";
import { BOOK_STATUSES, featuredBooks, insuranceTotals, warrantyState, WARRANTY_NOTICE_DAYS } from "@/domains/inventory/format";
import { listLoans } from "@/domains/inventory/loans";
import { listObjects } from "@/domains/inventory/objects";
import { listWishes } from "@/domains/inventory/wishes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Inventaire" };

/**
 * Inventaire (lot 8, ADR 0034) : la bibliothèque, les objets et leur valeur,
 * les garanties qui finissent, les prêts en cours, la wishlist et les papiers
 * d'identité (gardés dans le coffre des Documents : seules leurs échéances
 * sont montrées ici).
 */
export default async function InventoryPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [counts, allBooks, objects, loans, wishes, identity] = await Promise.all([
    bookCounts(pool),
    listBooks(pool),
    listObjects(pool),
    listLoans(pool, { open: true }),
    listWishes(pool, { obtained: false }),
    listDocuments(pool, { category: "identite" }),
  ]);
  const totals = insuranceTotals(objects);
  const ending = objects.filter((o) => warrantyState(o.warrantyUntil, today) === "ending");
  const papers = identity.documents.filter((d) => d.expiresOn).sort((a, b) => a.expiresOn!.localeCompare(b.expiresOn!));
  const books = Object.values(counts).reduce((s, n) => s + n, 0);
  const featured = featuredBooks(allBooks);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Inventaire</h1>
        <p className="page-intro">Tes livres, tes objets et leur valeur, ce que tu as prêté, ce qui te fait envie.</p>
      </div>
      <div className="g">
        <Panel id="chiffres" title="En chiffres" span={4}>
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>Livres</span>
              <span className="mono">{books}</span>
            </li>
            <li className="row">
              <span>Lus</span>
              <span className="mono">{counts.read}</span>
            </li>
            <li className="row">
              <span>Objets</span>
              <span className="mono">{objects.length}</span>
            </li>
            <li className="row">
              <span>Valeur pour l&apos;assurance</span>
              <span className="mono">{formatCents(totals.totalCents)}</span>
            </li>
            <li className="row">
              <span>Envies</span>
              <span className="mono">{wishes.length}</span>
            </li>
          </ul>
        </Panel>

        <Panel
          id="bibliotheque"
          title="Bibliothèque"
          aside={
            <>
              <b>{books}</b> · <Link href="/inventaire/bibliotheque">Voir en 3D</Link>
            </>
          }
          span={4}
        >
          {featured.length === 0 ? (
            <Empty>
              Pas encore de livre. <Link href="/inventaire/bibliotheque">Ajouter ou scanner un livre</Link>.
            </Empty>
          ) : (
            <>
              <p className="tiny soft" style={{ marginTop: 0 }}>
                En cours de lecture et derniers ajouts.
              </p>
              <ul className="cover-row">
                {featured.map((b) => (
                  <li key={b.id}>
                    <Link href={`/inventaire/livres/${b.id}`}>
                      {b.hasCover ? (
                        // eslint-disable-next-line @next/next/no-img-element -- image servie par SYLAS, taille fixe
                        <img src={`/api/inventaire/livres/${b.id}/couverture`} alt="" width={72} height={108} loading="lazy" />
                      ) : (
                        <span className="cover-placeholder" aria-hidden="true">
                          {b.title.slice(0, 1)}
                        </span>
                      )}
                      <span className="cover-title">{b.title}</span>
                    </Link>
                    <span className="tiny soft">
                      {b.status === "reading" ? "en cours" : BOOK_STATUSES[b.status as keyof typeof BOOK_STATUSES].toLowerCase()}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        <Panel id="prets" title="Prêts en cours" aside={<b>{loans.length}</b>} span={4}>
          {loans.length === 0 ? (
            <Empty>Rien de prêté, rien d&apos;emprunté.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {loans.slice(0, 6).map((l) => (
                <li key={l.id} className="row">
                  <span className="stack" style={{ gap: 2 }}>
                    <Link href={`/inventaire/${l.itemKind === "book" ? "livres" : "objets"}/${l.itemId}`}>{l.itemTitle}</Link>
                    <span className="tiny soft">{l.direction === "out" ? `Chez ${l.personName}` : `De ${l.personName}`}</span>
                  </span>
                  <span className="mono tiny" data-tone={l.dueOn && l.dueOn < today ? "critical" : undefined}>
                    {l.dueOn ? formatDay(l.dueOn) : "—"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Link className="lnk" href="/inventaire/prets">
            Tous les prêts →
          </Link>
        </Panel>

        <Panel id="garanties" title={`Garanties qui finissent (${WARRANTY_NOTICE_DAYS} jours)`} aside={<b>{ending.length}</b>} span={6}>
          {ending.length === 0 ? (
            <Empty>Aucune garantie ne finit bientôt.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {ending.map((o) => (
                <li key={o.id} className="row">
                  <Link href={`/inventaire/objets/${o.id}`}>{o.name}</Link>
                  <span className="mono tiny">{formatDay(o.warrantyUntil!)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="papiers" title="Papiers d'identité" aside={<Link href="/documents?categorie=identite">Coffre</Link>} span={6}>
          {papers.length === 0 ? (
            <Empty>
              Aucun papier avec une date d&apos;expiration dans le coffre. <Link href="/documents">Ranger un papier</Link> (chiffré).
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {papers.map((d) => (
                <li key={d.id} className="row">
                  <Link href={`/documents/${d.id}`}>{d.title}</Link>
                  <span className="mono tiny" data-tone={d.expiresOn! < today ? "critical" : undefined}>
                    {d.expiresOn! < today ? "Expiré · " : ""}
                    {formatDay(d.expiresOn!)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="tiny soft" style={{ marginTop: 8 }}>
            Les papiers restent dans le coffre chiffré des Documents ; SYLAS crée la tâche « Renouveler » avant l&apos;échéance.
          </p>
        </Panel>
      </div>
      <p className="tiny soft">
        États des livres :{" "}
        {Object.entries(BOOK_STATUSES)
          .map(([id, label]) => `${label} ${counts[id as keyof typeof counts]}`)
          .join(" · ")}
      </p>
    </div>
  );
}
