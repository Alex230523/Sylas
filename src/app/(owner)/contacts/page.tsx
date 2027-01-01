import Link from "@/components/link";
import { DirectorySearch } from "@/components/crm/directory-search";
import { Empty, LinkButton, LinkButtons, TabLinks } from "@/components/hud";
import { PersonForm } from "@/components/crm/person-form";
import { DirectoryResults } from "@/components/crm/directory-results";
import { DirectoryControls, FavoritesBand, NewListButton } from "@/components/crm/directory-controls";
import { formatDay } from "@/components/format";
import { listContexts } from "@/lib/contexts/contexts";
import { projectContexts } from "@/lib/contexts/projects";
import { localDate } from "@/lib/time";
import { writableAddressBookFor } from "@/domains/crm/address-books";
import { listTags } from "@/domains/crm/people";
import { countDuplicateCandidates } from "@/domains/crm/merge";
import { countContactProposals } from "@/domains/crm/proposals";
import { listOrganizations } from "@/domains/crm/organizations";
import {
  CHANNELS,
  getDirectorySettings,
  listContactLists,
  listFavorites,
  MISSING_FIELDS,
  MISSING_LABELS,
  searchDirectory,
  type CardField,
  type DirectoryEntry,
} from "@/domains/crm/directory";
import {
  directoryFilter,
  directorySearch,
  PRESET_VIEWS,
  presetOf,
  type DirectoryParams,
  type PresetView,
} from "@/domains/crm/directory-query";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Contacts" };

const PAGE = 60;
const CHANNEL_LABELS: Record<string, string> = { mail: "Adresse mail", phone: "Téléphone" };
const channelLabel = (c: string) => CHANNEL_LABELS[c] ?? c.charAt(0).toUpperCase() + c.slice(1);

/**
 * Annuaire des contacts (lot 3 ; Communication V7, étape 04, C3) : toutes les personnes en grille, sans filtre,
 * au premier accès ; liste compacte au choix. Recherche, filtres, tri, favoris, listes, sélection et export.
 * L'état tient dans l'adresse : la fiche y revient au même endroit, sur la même carte.
 */
export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<DirectoryParams & { nouvelle?: string; plus?: string }>;
}) {
  await requireOwnerPage();
  const params = await searchParams;
  const pool = getPool();
  const today = localDate();
  const settings = await getDirectorySettings(pool);
  const layout = params.affichage === "liste" ? "list" : params.affichage === "grille" ? "grid" : settings.layout;
  const filter = directoryFilter(params);
  const limit = Math.min(5000, PAGE * Math.max(1, Number(params.plus) || 1));
  const [result, tags, contexts, book, duplicates, favorites, lists, organizations, proposed] = await Promise.all([
    searchDirectory(pool, { ...filter, limit }),
    listTags(pool),
    listContexts(pool),
    writableAddressBookFor(pool),
    countDuplicateCandidates(pool, today),
    listFavorites(pool),
    listContactLists(pool),
    listOrganizations(pool),
    // Un compteur ne doit pas faire tomber l'annuaire.
    countContactProposals(pool).catch(() => 0),
  ]);
  const preset = presetOf(params);
  const projects = projectContexts(contexts.filter((c) => !c.archived_at));
  const search = directorySearch(params);
  const back = search.toString();
  const link = (patch: Record<string, string | undefined>) => {
    const qs = directorySearch(params, patch).toString();
    return qs ? `/contacts?${qs}` : "/contacts";
  };
  const toggleIn = (key: "projets" | "organisations" | "canaux" | "manquants", value: string) => {
    const current = String(params[key] ?? "")
      .split(",")
      .filter(Boolean);
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    return link({ [key]: next.join(",") || undefined });
  };

  // Les filtres actifs, chacun avec sa croix ; la remise à zéro garde la vue et l'affichage.
  const active: { label: string; href: string }[] = [
    ...(filter.q ? [{ label: `« ${filter.q} »`, href: link({ q: undefined }) }] : []),
    ...(filter.tag ? [{ label: `Étiquette ${filter.tag}`, href: link({ etiquette: undefined }) }] : []),
    ...(filter.projects ?? []).map((id) => ({
      label: `Projet ${projects.find((p) => p.id === id)?.label ?? id}`,
      href: toggleIn("projets", id),
    })),
    ...(filter.organizations ?? []).map((id) => ({
      label: `Organisation ${organizations.find((o) => o.id === id)?.name ?? "inconnue"}`,
      href: toggleIn("organisations", id),
    })),
    ...(filter.channels ?? []).map((c) => ({ label: channelLabel(c), href: toggleIn("canaux", c) })),
    ...(filter.missing ?? []).map((m) => ({ label: MISSING_LABELS[m], href: toggleIn("manquants", m) })),
    ...(filter.listId
      ? [{ label: `Liste ${lists.find((l) => l.id === filter.listId)?.name ?? ""}`, href: link({ liste: undefined }) }]
      : []),
  ];
  const resetHref = (() => {
    const qs = directorySearch({ vue: params.vue, affichage: params.affichage }).toString();
    return qs ? `/contacts?${qs}` : "/contacts";
  })();
  const first = result.people[0];

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Contacts</h1>
          <p className="page-intro">
            Tes contacts iCloud et les personnes propres à SYLAS. Ce que tu changes dans la fiche part vers l&apos;iPhone ; les étiquettes,
            notes d&apos;échanges et idées cadeaux restent ici.
          </p>
        </div>
        {/* 01/01/2027 : des boutons, plus des mots à flèche. Ce qu'il y a à traiter d'abord, le réglage au bout. */}
        <LinkButtons label="Raccourcis des contacts">
          {/* 29/12/2026 : les personnes avec qui Alex échange et qui n'ont pas de fiche. */}
          {proposed > 0 && (
            <LinkButton href="/contacts/proposes" count={proposed}>
              Fiches proposées
            </LinkButton>
          )}
          {/* Plan unique 35 : les doublons se regardent et se fusionnent avec accord, jamais d'office. */}
          <LinkButton href="/contacts/doublons" count={duplicates}>
            Doublons
          </LinkButton>
          {/* V7 08B : la file commune des questions et de la qualité du carnet. */}
          <LinkButton href="/contacts/a-completer">À compléter</LinkButton>
          {/* V7 C12 : les rappels choisis, les rythmes proposés, les cadeaux à venir. */}
          <LinkButton href="/contacts/relations">Relations à entretenir</LinkButton>
          {/* « Ma carte » : les liens (toi au centre, tes cercles) et les lieux (adresses actuelles), en deux onglets. */}
          <LinkButton href="/contacts/reseau">Ma carte</LinkButton>
          <LinkButton href="/reglages/contacts" icon="settings">
            Réglages des contacts
          </LinkButton>
        </LinkButtons>
      </div>

      <DirectorySearch initial={filter.q ?? ""} keep={[...search.entries()].filter(([k]) => k !== "q")} />

      <TabLinks
        label="Vues des contacts"
        tabs={(Object.keys(PRESET_VIEWS) as PresetView[]).map((id) => ({
          href: link({ vue: id === "tous" ? undefined : id, tri: undefined }),
          label: PRESET_VIEWS[id].label,
          current: id === preset,
        }))}
      />

      <FavoritesBand favorites={favorites} back={back} />

      <div className="row directory-head" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <h2 className="directory-title" id="liste-contacts">
          {filter.listId ? (lists.find((l) => l.id === filter.listId)?.name ?? "Liste") : PRESET_VIEWS[preset].label}{" "}
          <span className="muted">
            · {result.total} personne{result.total > 1 ? "s" : ""}
          </span>
        </h2>
        <div className="cluster directory-commands">
          {/* Une clé par état de l'annuaire : après un choix, le panneau se referme au lieu de couvrir les résultats. */}
          <details className="filter-menu" key={back}>
            <summary className="btn">Filtrer{active.length ? ` · ${active.length}` : ""}</summary>
            <div className="filter-panel">
              {projects.length > 0 && (
                <fieldset className="field-group">
                  <legend className="lbl">Projets</legend>
                  <div className="cluster">
                    {projects.map((p) => (
                      <Link
                        key={p.id}
                        className="chip"
                        href={toggleIn("projets", p.id)}
                        aria-current={filter.projects?.includes(p.id) ? "true" : undefined}
                      >
                        {p.label}
                      </Link>
                    ))}
                  </div>
                </fieldset>
              )}
              {organizations.length > 0 && (
                <fieldset className="field-group">
                  <legend className="lbl">Organisations</legend>
                  <div className="cluster">
                    {organizations.slice(0, 30).map((o) => (
                      <Link
                        key={o.id}
                        className="chip"
                        href={toggleIn("organisations", o.id)}
                        aria-current={filter.organizations?.includes(o.id) ? "true" : undefined}
                      >
                        {o.name}
                      </Link>
                    ))}
                  </div>
                </fieldset>
              )}
              <fieldset className="field-group">
                <legend className="lbl">Canaux</legend>
                <div className="cluster">
                  {CHANNELS.map((c) => (
                    <Link
                      key={c}
                      className="chip"
                      href={toggleIn("canaux", c)}
                      aria-current={filter.channels?.includes(c) ? "true" : undefined}
                    >
                      {channelLabel(c)}
                    </Link>
                  ))}
                </div>
              </fieldset>
              <fieldset className="field-group">
                <legend className="lbl">Données manquantes</legend>
                <div className="cluster">
                  {MISSING_FIELDS.map((m) => (
                    <Link
                      key={m}
                      className="chip"
                      href={toggleIn("manquants", m)}
                      aria-current={filter.missing?.includes(m) ? "true" : undefined}
                    >
                      {MISSING_LABELS[m]}
                    </Link>
                  ))}
                </div>
              </fieldset>
              {tags.length > 0 && (
                <fieldset className="field-group">
                  <legend className="lbl">Étiquettes</legend>
                  <div className="cluster">
                    {tags.map((t) => (
                      <Link
                        key={t.tag}
                        className="chip"
                        href={link({ etiquette: filter.tag === t.tag ? undefined : t.tag })}
                        aria-current={filter.tag === t.tag ? "true" : undefined}
                      >
                        {t.tag} <span className="mono muted">{t.count}</span>
                      </Link>
                    ))}
                  </div>
                </fieldset>
              )}
            </div>
          </details>
          <DirectoryControls
            sort={result.sort}
            layout={layout}
            columns={settings.listColumns}
            cardFields={settings.cardFields}
            search={directorySearch(params, { tri: undefined, affichage: undefined }).toString()}
            sample={first ? sampleOf(first) : null}
          />
          <Link className="btn" href="/contacts/importer">
            Importer
          </Link>
          <Link className="btn" href={`/contacts/exporter?${back}`}>
            Exporter
          </Link>
          <Link className="btn primary" href={`${link({})}${link({}).includes("?") ? "&" : "?"}nouvelle=1#nouvelle`}>
            Ajouter
          </Link>
        </div>
      </div>

      {active.length > 0 && (
        <div className="cluster active-filters" aria-label="Filtres actifs">
          {active.map((a) => (
            <Link key={a.label} className="chip" href={a.href} aria-label={`Retirer le filtre ${a.label}`}>
              {a.label} ×
            </Link>
          ))}
          <LinkButton href={resetHref}>Réinitialiser les filtres</LinkButton>
        </div>
      )}

      <nav className="cluster contact-lists" aria-label="Listes de contacts">
        <span className="tiny muted">Listes :</span>
        {lists.map((l) => (
          <Link
            key={l.id}
            className="chip"
            href={link({ liste: filter.listId === l.id ? undefined : l.id })}
            aria-current={filter.listId === l.id ? "true" : undefined}
          >
            {l.name} <span className="mono muted">{l.count}</span>
            {l.kind === "dynamic" && <span className="sr"> (dynamique)</span>}
          </Link>
        ))}
        <NewListButton projects={projects.map((p) => ({ id: p.id, label: p.label }))} tags={tags.map((t) => t.tag)} />
      </nav>

      <section aria-labelledby="liste-contacts">
        {result.people.length === 0 ? (
          <Empty>
            {active.length === 0 && preset === "tous"
              ? "Aucune personne pour l'instant : branche les contacts iCloud (Réglages › Contacts) ou crée une fiche ci-dessous."
              : "Personne ne correspond à ces critères. Une absence de résultat ne prouve pas qu'une donnée manque : elle n'est peut-être pas renseignée."}
          </Empty>
        ) : (
          <DirectoryResults
            people={result.people}
            total={result.total}
            layout={layout}
            cardFields={settings.cardFields}
            columns={settings.listColumns}
            lists={lists.filter((l) => l.kind === "manual").map((l) => ({ id: l.id, name: l.name }))}
            back={back}
            exportBase={`/contacts/exporter?${back}`}
          />
        )}
        {result.total > result.people.length && (
          <p className="directory-more">
            <Link
              className="btn"
              href={`${link({})}${link({}).includes("?") ? "&" : "?"}plus=${Math.floor(limit / PAGE) + 1}`}
              scroll={false}
            >
              Afficher {Math.min(PAGE, result.total - result.people.length)} de plus ({result.people.length} sur {result.total})
            </Link>
          </p>
        )}
      </section>

      <details className="panel" id="nouvelle" open={params.nouvelle === "1"}>
        <summary className="lbl" style={{ cursor: "pointer" }}>
          <span>Nouvelle personne</span>
        </summary>
        <div style={{ marginTop: 12 }}>
          <PersonForm contexts={contexts.map((c) => ({ id: c.id, label: c.label }))} icloudAvailable={book !== null} />
        </div>
      </details>
    </div>
  );
}

/** L'aperçu de « Personnaliser les cartes » : une vraie fiche, lue sur place (rien ne part ailleurs). */
function sampleOf(p: DirectoryEntry): { name: string; job: string | null; values: Partial<Record<CardField, string>> } {
  return {
    name: p.displayName,
    job: [p.jobTitle, p.organization].filter(Boolean).join(" · ") || null,
    values: {
      tags: p.tags.slice(0, 2).join(" · ") + (p.tags.length > 2 ? ` +${p.tags.length - 2}` : ""),
      contact: p.primaryContact?.value,
      last_exchange: p.lastExchangeAt
        ? `Dernier échange ${p.lastExchangeAt.toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" })}`
        : undefined,
      city: p.city ?? undefined,
      project: p.projects.map((x) => x.label).join(" · ") || undefined,
      birthday: p.nextBirthday ? `Anniversaire ${formatDay(p.nextBirthday.date)}` : undefined,
    },
  };
}
