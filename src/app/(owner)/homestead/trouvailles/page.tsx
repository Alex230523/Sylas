import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { FindCard, InboxCard, QuickAddFind, type FindChoices, type FindView } from "@/components/homestead/finds";
import { HomesteadTabs } from "@/components/notes/tabs";
import { findCounts, findFilterSchema, inboxFinds, listFinds, type Find } from "@/domains/homestead/finds";
import { FIND_KINDS, FIND_STATUSES, FIND_THEME_IDS, FIND_THEMES, SORTED_STATUS_IDS } from "@/domains/homestead/finds-format";
import { listElements, listSpaces } from "@/domains/homestead/spaces";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Trouvailles du Homestead" };
export const dynamic = "force-dynamic";

/**
 * Trouvailles du Homestead (lot 11, ADR 0038) : tout ce qu'Alex repère pour
 * la maison future — équipements et fournisseurs, idées, liens utiles — au
 * même endroit. En haut, le champ unique et la boîte « À trier » ; puis la
 * recherche (mots, thème, sorte, état, espace) dans tout le reste.
 */
type Search = Promise<Record<string, string | string[] | undefined>>;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;

function view(find: Find): FindView {
  return {
    id: find.id,
    title: find.title,
    notes: find.notes,
    kind: find.kind,
    status: find.status,
    theme: find.theme,
    shelf: find.shelf,
    elementId: find.elementId,
    spaceId: find.spaceId,
    url: find.url,
    site: find.site,
    price: find.priceCents === null ? null : find.priceCents / 100,
    pros: find.pros,
    cons: find.cons,
    rawText: find.rawText,
    hasImage: find.hasImage,
    proposal: find.proposal,
    proposalStatus: find.proposalStatus,
  };
}

export default async function FindsPage({ searchParams }: { searchParams: Search }) {
  await requireOwnerPage();
  const params = await searchParams;
  const parsed = findFilterSchema.safeParse({
    q: one(params.q),
    kind: one(params.sorte),
    theme: one(params.theme),
    status: one(params.etat),
    spaceId: one(params.espace),
  });
  const filters = parsed.success ? parsed.data : { limit: 200 };
  const pool = getPool();
  const [inbox, finds, counts, spaces, elements] = await Promise.all([
    inboxFinds(pool),
    listFinds(pool, filters),
    findCounts(pool),
    listSpaces(pool),
    listElements(pool),
  ]);
  const choices: FindChoices = {
    kinds: Object.entries(FIND_KINDS).map(([id, label]) => ({ id, label })),
    statuses: SORTED_STATUS_IDS.map((id) => ({ id, label: FIND_STATUSES[id] })),
    themes: FIND_THEME_IDS.map((id) => ({ id, label: FIND_THEMES[id].label })),
    spaces: spaces.map((s) => ({ id: s.id, label: s.name })),
    elements: elements.map((e) => ({ id: e.id, label: e.name })),
  };
  const filtered = Boolean(filters.q || filters.kind || filters.theme || filters.status || filters.spaceId);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Trouvailles</h1>
        <p className="page-intro">
          Équipements, fournisseurs, idées et liens pour la maison. Ajoute en un geste ici, depuis le partage de l&apos;iPhone ou à la voix
          ; retrouve tout par un mot, un thème ou un espace.
        </p>
      </div>
      <HomesteadTabs current="/homestead/trouvailles" />
      <QuickAddFind focusOnHash />

      {inbox.length > 0 && (
        <Panel id="a-trier" title="À trier" aside={<b>{inbox.length}</b>} span={12}>
          <div className="find-grid">
            {inbox.map((find) => (
              <InboxCard key={find.id} find={view(find)} choices={choices} />
            ))}
          </div>
        </Panel>
      )}

      <Panel id="recherche" title="Chercher" aside={<b>{counts.total}</b>} span={12}>
        <form className="find-filters" method="get" role="search" aria-label="Chercher dans les trouvailles">
          <label className="field" style={{ flex: 2 }}>
            <span>Mots</span>
            <input
              className="input"
              name="q"
              type="search"
              defaultValue={filters.q ?? ""}
              placeholder="batterie, sans chlore, sauna…"
              maxLength={200}
            />
          </label>
          <label className="field">
            <span>Thème</span>
            <select className="select" name="theme" defaultValue={filters.theme ?? ""}>
              <option value="">Tous</option>
              {FIND_THEME_IDS.map((id) => (
                <option key={id} value={id}>
                  {FIND_THEMES[id].label} ({counts.byTheme[id] ?? 0})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Sorte</span>
            <select className="select" name="sorte" defaultValue={filters.kind ?? ""}>
              <option value="">Toutes</option>
              {choices.kinds.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>État</span>
            <select className="select" name="etat" defaultValue={filters.status ?? ""}>
              <option value="">Tous</option>
              {choices.statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Espace</span>
            <select className="select" name="espace" defaultValue={filters.spaceId ?? ""}>
              <option value="">Tous</option>
              {choices.spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <div className="cluster" style={{ alignSelf: "end" }}>
            <button type="submit" className="btn">
              Chercher
            </button>
            {filtered && (
              <Link className="btn" href="/homestead/trouvailles">
                Tout voir
              </Link>
            )}
          </div>
        </form>
        <nav className="find-themes" aria-label="Thèmes">
          {FIND_THEME_IDS.filter((id) => counts.byTheme[id]).map((id) => (
            <Link
              key={id}
              className="chip"
              href={`/homestead/trouvailles?theme=${id}`}
              aria-current={filters.theme === id ? "page" : undefined}
            >
              {FIND_THEMES[id].label} <span className="mono">{counts.byTheme[id]}</span>
            </Link>
          ))}
        </nav>
        <p className="tiny muted" role="status">
          {filtered
            ? `${finds.length} trouvaille${finds.length > 1 ? "s" : ""} pour cette recherche.`
            : `${counts.total} trouvaille${counts.total > 1 ? "s" : ""} rangée${counts.total > 1 ? "s" : ""}, les retenues et choisies d'abord.`}
        </p>
        {finds.length === 0 ? (
          <Empty>
            {filtered
              ? "Rien ne correspond. Essaie un autre mot, ou « Tout voir »."
              : "Pas encore de trouvaille : ajoute un lien ou une idée, ou importe le catalogue de Notion (docs/runbooks/importer-depuis-notion.md)."}
          </Empty>
        ) : (
          <div className="find-grid">
            {finds.map((find) => (
              <FindCard
                key={find.id}
                find={view(find)}
                choices={choices}
                labels={{
                  kind: find.kind ? FIND_KINDS[find.kind] : "",
                  status: FIND_STATUSES[find.status],
                  theme: find.theme ? FIND_THEMES[find.theme].label : "",
                  place: [find.spaceName, find.elementName].filter(Boolean).join(" · "),
                }}
              />
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
