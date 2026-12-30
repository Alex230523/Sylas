import { WishlistShare } from "@/components/inventory/wishlist-share";
import { listShareLinks } from "@/domains/inventory/public-wishlist";
import { localDate } from "@/lib/time";
import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { objectCategoryOptions, wishPriorityOptions } from "@/components/inventory/choices";
import { RemoveButton, WishObtain } from "@/components/inventory/forms";
import { WishAddButton, WishEditButton } from "@/components/inventory/wish-dialogs";
import { ScrollTabs } from "@/components/scroll-tabs";
import { formatCents } from "@/domains/finances/format";
import { WISH_PRIORITIES, WISH_PRIORITY_IDS } from "@/domains/inventory/format";
import { listWishes, type Wish } from "@/domains/inventory/wishes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Wishlist" };

const VIEWS = { priorite: "Par priorité", categorie: "Par catégorie", obtenues: "Obtenues" } as const;
type View = keyof typeof VIEWS;
const NO_CATEGORY = "Sans catégorie";

/**
 * Wishlist (lot 8). Depuis le 30/12/2026, le format de la page Notion d'Alex : des cartes, rangées par priorité (ses
 * cinq mots) ou par catégorie (une envie peut en avoir plusieurs, elle apparaît alors sous chacune), et les envies
 * obtenues à part. « Je l'ai » fait toujours entrer l'envie dans l'inventaire.
 */
export default async function WishlistPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  await requireOwnerPage();
  const { vue } = await searchParams;
  const view: View = vue === "categorie" || vue === "obtenues" ? vue : "priorite";
  const pool = getPool();
  const [wishes, allLinks] = await Promise.all([listWishes(pool), listShareLinks(pool)]);
  const links = allLinks.filter((l) => !l.revokedAt);
  const open = wishes.filter((w) => !w.obtainedOn);
  const obtained = wishes.filter((w) => w.obtainedOn);
  const total = open.reduce((s, w) => s + (w.priceCents ?? 0), 0);
  const known = [...new Set(wishes.flatMap((w) => w.categories))].sort((a, b) => a.localeCompare(b, "fr"));

  const groups: { title: string; wishes: Wish[] }[] =
    view === "priorite"
      ? WISH_PRIORITY_IDS.map((p) => ({ title: WISH_PRIORITIES[p], wishes: open.filter((w) => w.priority === p) }))
      : [...known, NO_CATEGORY].map((c) => ({
          title: c,
          wishes: open.filter((w) => (c === NO_CATEGORY ? w.categories.length === 0 : w.categories.includes(c))),
        }));

  const card = (w: Wish) => (
    <li key={w.id} className="find-card">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <p className="find-title">
          {w.url ? (
            <a href={w.url} target="_blank" rel="noreferrer noopener">
              {w.name}
              <span className="sr"> (nouvel onglet)</span>
            </a>
          ) : (
            w.name
          )}
        </p>
        <b className="mono">{w.priceCents !== null ? formatCents(w.priceCents) : "—"}</b>
      </div>
      <p className="cluster" style={{ margin: 0, gap: 6 }}>
        <span className="pill">{WISH_PRIORITIES[w.priority]}</span>
        {w.categories.map((c) => (
          <span key={c} className="chip">
            {c}
          </span>
        ))}
      </p>
      {w.notes && <p className="find-notes tiny">{w.notes}</p>}
      <div className="cluster">
        <WishObtain id={w.id} name={w.name} categories={objectCategoryOptions} />
        <WishEditButton
          wish={{
            id: w.id,
            name: w.name,
            price: w.priceCents === null ? null : w.priceCents / 100,
            url: w.url,
            priority: w.priority,
            categories: w.categories,
            notes: w.notes,
          }}
          priorities={wishPriorityOptions}
          known={known}
        />
        <RemoveButton path={`/api/inventaire/envies/${w.id}`} label="Retirer" confirm={`Retirer « ${w.name} » de la wishlist ?`} />
      </div>
    </li>
  );

  return (
    <div className="stack">
      <div className="cluster" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1 className="page-title">Wishlist</h1>
          <p className="page-intro">
            Ce qui te fait envie : {open.length} envie{open.length > 1 ? "s" : ""}
            {total > 0 ? `, ${formatCents(total)} pour celles qui ont un prix` : ""}. Quand tu l&apos;as, « Je l&apos;ai » l&apos;ajoute à
            l&apos;inventaire avec son prix.
          </p>
        </div>
        <WishAddButton priorities={wishPriorityOptions} known={known} />
      </div>
      <ScrollTabs label="Vue de la wishlist">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Link
            key={v}
            href={v === "priorite" ? "/inventaire/wishlist" : `/inventaire/wishlist?vue=${v}`}
            aria-current={v === view ? "page" : undefined}
          >
            {VIEWS[v]}
            {v === "obtenues" ? ` (${obtained.length})` : ""}
          </Link>
        ))}
      </ScrollTabs>

      {view === "obtenues" ? (
        <Panel id="obtenues" title="Obtenues" aside={<b>{obtained.length}</b>} span={12}>
          {obtained.length === 0 ? (
            <Empty>Rien d&apos;obtenu pour l&apos;instant.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {obtained.map((w) => (
                <li key={w.id} className="row">
                  <span>{w.objectId ? <Link href={`/inventaire/objets/${w.objectId}`}>{w.name}</Link> : w.name}</span>
                  <span className="mono tiny">{formatDay(w.obtainedOn!)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : open.length === 0 ? (
        <Panel id="envies" title="Envies" span={12}>
          <Empty>Rien pour l&apos;instant : ajoute une envie avec « + », ou importe ta wishlist Notion.</Empty>
        </Panel>
      ) : (
        groups
          .filter((g) => g.wishes.length > 0)
          .map((g, i) => (
            <Panel key={g.title} id={`envies-${i}`} title={g.title} aside={<b>{g.wishes.length}</b>} span={12}>
              <ul className="find-grid" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {g.wishes.map(card)}
              </ul>
            </Panel>
          ))
      )}
      <Panel id="partager" title="Partager par un lien" aside={<b>{links.length}</b>} span={12}>
        <div className="stack" style={{ gap: 8 }}>
          <p className="tiny soft">
            Qui a le lien voit tes envies (nom, prix, lien, catégories, description) et coche « Je le prends », sans compte. Les autres
            visiteurs et tes proches le voient ; <strong>toi, jamais</strong>. Un lien ne s&apos;ouvre que sur ton réseau Tailscale tant que
            tu n&apos;as pas ouvert cette seule page sur Internet (docs/runbooks/ouvrir-la-wishlist.md).
          </p>
          <WishlistShare links={links.map((l) => ({ id: l.id, label: l.label, createdOn: localDate(l.createdAt) }))} />
        </div>
      </Panel>
    </div>
  );
}
