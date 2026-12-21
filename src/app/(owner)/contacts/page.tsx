import Link from "next/link";
import { formatAgo, formatDay } from "@/components/format";
import { Avatar, ContextChip, TabLinks, Empty } from "@/components/hud";
import { PersonForm } from "@/components/crm/person-form";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate } from "@/lib/time";
import { writableAddressBookFor } from "@/domains/crm/address-books";
import { listPeople, listTags, type PeopleFilter } from "@/domains/crm/people";
import { countDuplicateCandidates } from "@/domains/crm/merge";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Contacts" };

const VIEWS = {
  tous: { label: "Tous", filter: {} },
  importants: { label: "Importants", filter: { important: true } },
  "a-relancer": { label: "À relancer", filter: { dueForContact: true } },
  anniversaires: { label: "Anniversaires (30 j)", filter: { birthdayWithinDays: 30, sort: "birthday" } },
  "sans-nouvelles": { label: "Sans nouvelles (90 j)", filter: { noNewsSinceDays: 90, important: true } },
  recents: { label: "Échanges récents", filter: { sort: "recent" } },
} as const satisfies Record<string, { label: string; filter: PeopleFilter }>;
type View = keyof typeof VIEWS;

const SYNC_LABEL = { pending_create: "à créer dans iCloud", pending_update: "à envoyer", pending_delete: "suppression en cours" } as const;

/**
 * CRM (lot 3) : les personnes d'Alex — contacts iCloud et fiches propres à
 * SYLAS —, avec leur dernier échange, leur prochain anniversaire et les vues
 * qui servent : importants, à relancer, anniversaires, sans nouvelles.
 */
export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string; q?: string; etiquette?: string; contexte?: string; nouvelle?: string }>;
}) {
  await requireOwnerPage();
  const params = await searchParams;
  const view: View = params.vue && params.vue in VIEWS ? (params.vue as View) : "tous";
  const pool = getPool();
  const today = localDate();
  const [people, tags, contexts, book, duplicates] = await Promise.all([
    listPeople(pool, {
      ...VIEWS[view].filter,
      q: params.q || undefined,
      tag: params.etiquette || undefined,
      contextId: params.contexte || undefined,
    }),
    listTags(pool),
    listContexts(pool),
    writableAddressBookFor(pool),
    countDuplicateCandidates(pool, today),
  ]);
  const link = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = {
      vue: view === "tous" ? undefined : view,
      q: params.q,
      etiquette: params.etiquette,
      contexte: params.contexte,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const qs = next.toString();
    return qs ? `/contacts?${qs}` : "/contacts";
  };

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
        <div className="cluster">
          {/* Plan unique 35 : les doublons se regardent et se fusionnent avec accord, jamais d'office. */}
          <Link className="lnk" href="/contacts/doublons">
            {duplicates ? `Doublons possibles (${duplicates}) →` : "Doublons →"}
          </Link>
          <Link className="lnk" href="/reglages/contacts">
            Réglages des contacts →
          </Link>
        </div>
      </div>

      <TabLinks
        label="Vues des contacts"
        tabs={(Object.keys(VIEWS) as View[]).map((id) => ({
          href: link({ vue: id === "tous" ? undefined : id }),
          label: VIEWS[id].label,
          current: id === view,
        }))}
      />

      <form className="cluster" style={{ alignItems: "flex-end" }} action="/contacts" method="get" role="search">
        {view !== "tous" && <input type="hidden" name="vue" value={view} />}
        <label className="field" style={{ flex: "1 1 260px" }}>
          <span>Chercher (nom, organisation, adresse)</span>
          <input className="input" name="q" defaultValue={params.q ?? ""} maxLength={100} />
        </label>
        <label className="field">
          <span>Contexte</span>
          <select className="select" name="contexte" defaultValue={params.contexte ?? ""}>
            <option value="">Tous</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {params.etiquette && <input type="hidden" name="etiquette" value={params.etiquette} />}
        <button type="submit" className="btn">
          Filtrer
        </button>
      </form>

      {tags.length > 0 && (
        <div className="cluster" aria-label="Étiquettes">
          {tags.map((t) => (
            <Link
              key={t.tag}
              className="chip"
              href={link({ etiquette: params.etiquette === t.tag ? undefined : t.tag })}
              aria-current={params.etiquette === t.tag ? "true" : undefined}
            >
              {t.tag} <span className="mono muted">{t.count}</span>
            </Link>
          ))}
        </div>
      )}

      <section className="panel" aria-labelledby="liste-contacts">
        <h2 id="liste-contacts" className="lbl">
          <span>{VIEWS[view].label}</span>
          <span>{people.length}</span>
        </h2>
        {people.length === 0 ? (
          <Empty>
            {view === "tous" && !params.q && !params.etiquette
              ? "Aucune personne pour l'instant : branche les contacts iCloud (Réglages › Contacts) ou crée une fiche ci-dessous."
              : "Personne ne correspond à cette vue."}
          </Empty>
        ) : (
          <ul className="list">
            {people.map((p) => (
              <li key={p.id} className="row person-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                <Avatar name={p.displayName} />
                <div style={{ minWidth: 0, flex: "1 1 280px" }}>
                  <Link href={`/contacts/${p.id}`}>{p.displayName}</Link>
                  {p.important && (
                    <span className="mono tiny acc">
                      {" "}
                      ★<span className="sr"> importante</span>
                    </span>
                  )}
                  {(p.jobTitle || p.organization) && (
                    <p className="tiny soft">{[p.jobTitle, p.organization].filter(Boolean).join(" · ")}</p>
                  )}
                  <p className="tiny muted">
                    {p.source === "icloud" ? "iCloud" : "SYLAS"}
                    {p.syncState in SYNC_LABEL && ` · ${SYNC_LABEL[p.syncState as keyof typeof SYNC_LABEL]}`}
                    {" · dernier échange "}
                    {formatAgo(p.lastInteractionAt)}
                    {p.contactDueOn && p.contactDueOn <= today && " · à relancer"}
                  </p>
                </div>
                <div className="cluster">
                  {p.nextBirthday && p.nextBirthday.inDays <= 30 && (
                    <span className="due mono tiny" data-tone={p.nextBirthday.inDays === 0 ? "today" : "soon"}>
                      {p.nextBirthday.inDays === 0 ? "Anniversaire aujourd'hui" : `Anniversaire ${formatDay(p.nextBirthday.date)}`}
                      {p.nextBirthday.age ? ` (${p.nextBirthday.age} ans)` : ""}
                    </span>
                  )}
                  {p.tags.slice(0, 3).map((t) => (
                    <span key={t} className="chip">
                      {t}
                    </span>
                  ))}
                  {p.contextLabel && <ContextChip label={p.contextLabel} color={p.contextColor} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="panel" open={params.nouvelle === "1"}>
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
