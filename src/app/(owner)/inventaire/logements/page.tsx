import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { LodgingAdopt, LodgingSelect } from "@/components/inventory/lodging-controls";
import { ScrollTabs } from "@/components/scroll-tabs";
import { formatCents } from "@/domains/finances/format";
import { listLodgings, lodgingContents } from "@/domains/inventory/lodgings";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Logements" };
export const dynamic = "force-dynamic";

/**
 * Un onglet par logement (30/12/2026, demande d'Alex) : « Chez moi », le Homestead, et chaque bien de Finances coché
 * « J'utilise ce logement ». Chacun montre ce qui y est rangé : objets et consommables. Les livres gardent leur
 * place par meuble dans Bibliothèque.
 */
export default async function LodgingsPage({ searchParams }: { searchParams: Promise<{ logement?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const lodgings = await listLodgings(pool);
  const wanted = (await searchParams).logement;
  const current = lodgings.find((l) => l.key === wanted) ?? lodgings[0]!;
  const contents = await lodgingContents(pool, current.key);
  const options = lodgings.map((l) => ({ key: l.key, label: l.label }));
  const unplaced = contents.unplaced.objects + contents.unplaced.consumables;
  const value = contents.objects.reduce((s, o) => s + (o.valueCents ?? 0), 0);
  const rooms = [...new Set(contents.objects.map((o) => o.room ?? "Sans pièce"))];

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Logements</h1>
        <p className="page-intro">
          Ce qui est rangé dans chaque logement que tu utilises. Un bien de <Link href="/finances/biens">Finances › Biens</Link> coché «
          J&apos;utilise ce logement » a son onglet ici.
        </p>
      </div>
      <ScrollTabs label="Logement">
        {lodgings.map((l) => (
          <Link key={l.key} href={`/inventaire/logements?logement=${l.key}`} aria-current={l.key === current.key ? "page" : undefined}>
            {l.label} ({l.objects + l.consumables})
          </Link>
        ))}
      </ScrollTabs>

      {unplaced > 0 && (
        <div className="cluster">
          <p className="tiny muted" style={{ margin: 0 }}>
            {contents.unplaced.objects} objet{contents.unplaced.objects > 1 ? "s" : ""} et {contents.unplaced.consumables} consommable
            {contents.unplaced.consumables > 1 ? "s" : ""} ne disent pas encore où ils sont.
          </p>
          <LodgingAdopt lodging={current.key} label={current.label} count={unplaced} />
        </div>
      )}

      <Panel id="objets" title={`Objets : ${current.label}`} aside={<b>{contents.objects.length}</b>} span={12}>
        {contents.objects.length === 0 ? (
          <Empty>
            Aucun objet rangé ici. Sur la fiche d&apos;un <Link href="/inventaire/objets">objet</Link>, choisis « Rangé dans ».
          </Empty>
        ) : (
          <div className="stack">
            {value > 0 && <p className="mono tiny muted">Valeur des objets chiffrés : {formatCents(value)}</p>}
            {rooms.map((room) => (
              <section key={room} className="stack" style={{ gap: 8 }} aria-label={room}>
                <h3 className="plan-side-sub">{room}</h3>
                <ul className="list" style={{ gap: 8 }}>
                  {contents.objects
                    .filter((o) => (o.room ?? "Sans pièce") === room)
                    .map((o) => (
                      <li key={o.id} className="row" style={{ flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
                        <span className="stack" style={{ gap: 2, minWidth: 0 }}>
                          <Link href={`/inventaire/objets/${o.id}`}>{o.name}</Link>
                          <span className="mono tiny muted">{o.valueCents !== null ? formatCents(o.valueCents) : "—"}</span>
                        </span>
                        <LodgingSelect itemId={o.id} name={o.name} value={current.key} lodgings={options} />
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Panel>

      <Panel id="consommables" title={`Consommables : ${current.label}`} aside={<b>{contents.consumables.length}</b>} span={12}>
        {contents.consumables.length === 0 ? (
          <Empty>
            Aucun consommable rangé ici. Dans <Link href="/inventaire/consommables">Consommables</Link>, choisis « Rangé dans ».
          </Empty>
        ) : (
          <ul className="list" style={{ gap: 8 }}>
            {contents.consumables.map((c) => (
              <li key={c.id} className="row" style={{ flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
                <span className="stack" style={{ gap: 2, minWidth: 0 }}>
                  <span>{c.name}</span>
                  <span className="mono tiny muted">
                    {c.count}
                    {c.low ? " · à racheter" : ""}
                  </span>
                </span>
                <LodgingSelect itemId={c.id} name={c.name} value={current.key} lodgings={options} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {current.kind === "site" && (
        <p className="tiny muted">
          Les livres et les meubles de ce logement sont dans{" "}
          <Link href={`/inventaire/bibliotheque?maison=${current.key}`}>Bibliothèque</Link>, étagère par étagère.
        </p>
      )}
    </div>
  );
}
