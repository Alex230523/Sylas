import Link from "@/components/link";
import { Empty, Tag, ButtonIcon } from "@/components/hud";
import { ParcelStatus } from "@/components/mail/mail-detail";
import { FicheButton, FicheHost } from "@/components/today/fiche-dialog";
import { formatDateTime, formatDay } from "@/components/format";
import { TransformButton } from "@/components/transform/transform-dialog";
import { SplitPane } from "@/components/split-pane";
import { AccountSelect } from "@/components/mail/account-select";
import { classifyTargets } from "@/components/mail/classify-targets";
import { ImportantSuggestions } from "@/components/mail/important-suggestions";
import { importantSuggestions, type ImportantSuggestion } from "@/domains/mail/important";
import { SenderTools } from "@/components/mail/sender-tools";
import { RESULTS_MAX } from "@/domains/mail/manage-results";
import { CategoryPicker } from "@/components/mail/category-picker";
import { ConversationActions } from "@/components/mail/conversation-actions";
import { ConversationList } from "@/components/mail/conversation-list";
import { FollowButton, FollowupList } from "@/components/mail/followups";
import { toFollowupView } from "@/components/mail/followup-view";
import { NewMailButton, ResumeDraftButton } from "@/components/mail/composer/composer-host";
import { listCompositions } from "@/domains/mail/compositions";
import { UndoBar } from "@/components/mail/undo-bar";
import { pendingUndo, snoozeOf } from "@/domains/mail/manage";
import { snoozeChoices, snoozeLabel } from "@/domains/mail/snooze";
import { RememberedDetails } from "@/components/mail/remembered-details";
import { ThreadView, type ThreadMessageView } from "@/components/mail/thread-view";
import { localDate } from "@/lib/time";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { listMailAccounts } from "@/domains/mail/inbox";
import { CATEGORY_SECTIONS, listCategories } from "@/domains/mail/categories";
import { photosByEmail } from "@/domains/crm/photos";
import {
  CONVERSATION_VIEW_LABELS,
  CONVERSATION_VIEWS,
  conversationCounts,
  effectiveCategories,
  getConversation,
  initiallyExpanded,
  LEGACY_VIEW_CATEGORY,
  listConversations,
  type ConversationView,
} from "@/domains/mail/conversations";
import { flagSyncStates } from "@/domains/mail/reading";
import { countFollowups, followupDelays, followupOfMail, listFollowups } from "@/domains/mail/followups";
import { possibleReplies } from "@/domains/mail/followup-elsewhere";
import { DEFAULT_FOLLOWUP_DAYS } from "@/domains/mail/followup-rules";
import { listOpenParcels } from "@/domains/mail/parcels";
import { formatAddress } from "@/domains/mail/addresses";
import { pageAppearance } from "@/server/appearance";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { ScrollTabs } from "@/components/scroll-tabs";
import { MailNavBody } from "@/components/mail/nav-toggle";

export const metadata = { title: "Mails" };

const EMPTY: Record<ConversationView, string> = {
  important: "Aucun fil important : seuls ceux que tu étoiles ou valides y entrent.",
  boite: "Boîte de réception vide.",
  "a-traiter": "Rien n'attend : aucun mail ne demande d'action, de réponse ou n'a d'échéance.",
  envoyes: "Aucun mail envoyé.",
  brouillons: "Aucun brouillon de réponse en cours.",
  suivis: "Aucune réponse attendue.",
  "en-attente": "Aucune conversation en attente.",
  archives: "Aucun mail archivé.",
  indesirables: "Aucun indésirable.",
  corbeille: "Corbeille vide.",
  tout: "Aucun mail.",
};

const STATUS: Record<string, string> = {
  ordered: "Commandé",
  shipped: "Expédié",
  delivered: "Livré",
  returned: "Retourné",
  cancelled: "Annulé",
};

/** Le motif d'une suggestion « Important », en toutes lettres. */
function importantWhy(s: ImportantSuggestion, today: string): string {
  const parts = s.reasons.map((r) =>
    r === "urgent"
      ? "jugé critique par le tri"
      : r === "due"
        ? s.dueOn! < today
          ? `échéance dépassée (${formatDay(s.dueOn!)})`
          : s.dueOn === today
            ? "échéance aujourd'hui"
            : `échéance ${formatDay(s.dueOn!)}`
        : r === "reply"
          ? "attend ta réponse"
          : r === "action"
            ? "demande une action"
            : s.relation!,
  );
  const text = parts.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const PRIMARY: ConversationView[] = ["important", "boite", "a-traiter", "suivis"];
const SECONDARY: ConversationView[] = ["envoyes", "brouillons", "en-attente", "archives", "indesirables", "corbeille", "tout"];

const sizeLabel = (bytes: number | null | undefined) =>
  bytes == null
    ? null
    : bytes < 1024
      ? `${bytes} o`
      : bytes < 1048576
        ? `${Math.round(bytes / 1024)} Ko`
        : `${(bytes / 1048576).toFixed(1)} Mo`;
const dateLabel = new Intl.DateTimeFormat("fr-BE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Brussels" });

type Params = {
  vue?: string;
  compte?: string;
  projet?: string;
  casquette?: string;
  categorie?: string;
  q?: string;
  segment?: string;
  apercu?: string;
  fil?: string;
  message?: string;
};

/**
 * Les Mails en trois colonnes (Communication V7, M5 à M7) : le menu des vues (comptes, Important, Boîte de
 * réception, À traiter, projets existants, 22 catégories, dossiers), la liste par conversation, et le fil
 * ouvert à droite. Aucun fil n'est ouvert d'office ; l'adresse garde la vue, les filtres et le fil ouvert, et
 * les anciennes adresses (?vue=factures, /mails/<id>) répondent toujours.
 */
export default async function MailsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireOwnerPage();
  const params = await searchParams;
  const pool = getPool();
  const today = localDate();
  const slug = (value?: string) => (value && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value) ? value : undefined);
  const uuid = (value?: string) => (value && /^[0-9a-f-]{36}$/i.test(value) ? value : undefined);

  const [accounts, contexts, categories, appearance, compositions] = await Promise.all([
    listMailAccounts(pool),
    listContexts(pool),
    listCategories(pool),
    pageAppearance(),
    // V7 M11 : les nouveaux mails en cours, repris depuis la vue Brouillons.
    params.vue === "brouillons" ? listCompositions(pool) : Promise.resolve([]),
  ]);
  const account = accounts.find((a) => a.id === params.compte);
  const legacyCategory = params.vue ? LEGACY_VIEW_CATEGORY[params.vue] : undefined;
  const categoryId = categories.find((c) => c.id === (slug(params.categorie) ?? legacyCategory))?.id;
  const projects = contexts.filter(isProjectContext);
  const projectId = projects.find((p) => p.id === slug(params.projet))?.id;
  // « ?casquette= » : l'ancien lien d'une fenêtre de projet, qui filtrait sur n'importe quelle casquette.
  const casquette = !projectId ? contexts.find((c) => c.id === slug(params.casquette))?.id : undefined;
  const view: ConversationView = (CONVERSATION_VIEWS as readonly string[]).includes(params.vue ?? "")
    ? (params.vue as ConversationView)
    : "a-traiter";
  const q = params.q?.trim().slice(0, 200) || undefined;
  const segment: "tous" | "lus" | "non-lus" = params.segment === "lus" || params.segment === "non-lus" ? params.segment : "tous";
  const summaries = params.apercu === "resume";
  const fil = uuid(params.fil);

  // Une seule fonction pour toutes les adresses : changer de vue garde le compte ; changer de segment ou
  // d'aperçu garde la vue, la recherche et le fil ouvert.
  const current: Record<string, string | undefined> = {
    vue: categoryId && legacyCategory ? params.vue : view === "a-traiter" || categoryId || projectId ? undefined : view,
    compte: account?.id,
    projet: projectId,
    casquette,
    categorie: legacyCategory ? undefined : categoryId,
    q,
    segment: segment === "tous" ? undefined : segment,
    apercu: summaries ? "resume" : undefined,
    fil,
  };
  const href = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...current, ...patch })) if (v) next.set(k, v);
    const qs = next.toString();
    return qs ? `/mails?${qs}` : "/mails";
  };
  const viewHref = (patch: Record<string, string | undefined>) =>
    href({ vue: undefined, projet: undefined, casquette: undefined, categorie: undefined, q: undefined, fil: undefined, ...patch });

  // Étape 10A : la vue « En attente de réponse » montre des suivis (personne, délai, état), pas des lignes de mails.
  const followView = view === "suivis" && !q && !categoryId;
  const listQuery = {
    view: q ? ("tout" as const) : view,
    connectorId: account?.id,
    projectId: projectId ?? casquette,
    categoryId,
    q,
    segment,
    keepMailId: fil,
  };
  const followFilter = { connectorId: account?.id, projectId: projectId ?? casquette, today };
  const [list, counts, conversation, parcels, undo, snooze, followCount, followed, follow] = await Promise.all([
    accounts.length && !followView ? listConversations(pool, { ...listQuery, limit: 100 }) : Promise.resolve({ rows: [], total: 0 }),
    conversationCounts(pool, account?.id),
    fil ? getConversation(pool, fil) : Promise.resolve(null),
    listOpenParcels(pool, today),
    pendingUndo(pool),
    fil ? snoozeOf(pool, fil) : Promise.resolve(null),
    countFollowups(pool, account?.id),
    fil ? followupOfMail(pool, fil, today) : Promise.resolve(null),
    followView
      ? Promise.all([
          listFollowups(pool, followFilter),
          listFollowups(pool, { ...followFilter, closedWithinDays: 30, limit: 30 }),
          possibleReplies(pool, getKeyring()),
          followupDelays(pool),
        ])
      : Promise.resolve(null),
  ]);
  const followViews = follow
    ? [follow[0], follow[1]].map((group) =>
        group.map((f) =>
          toFollowupView(f, {
            today,
            href: href({ fil: f.mailId }),
            openMailId: fil,
            possible: follow[2].find((p) => p.followupId === f.id),
          }),
        ),
      )
    : null;
  const choices = snoozeChoices(new Date()).map((c) => ({ id: c.id, label: c.label, at: c.at.toISOString(), atLabel: snoozeLabel(c.at) }));

  const title = q
    ? `Recherche « ${q} »`
    : categoryId
      ? (categories.find((c) => c.id === categoryId)?.label ?? "Catégorie")
      : projectId || casquette
        ? (contexts.find((c) => c.id === (projectId ?? casquette))?.label ?? "Projet")
        : CONVERSATION_VIEW_LABELS[view];
  const active = (patch: { vue?: ConversationView; projet?: string; categorie?: string }) =>
    !q &&
    ((patch.vue !== undefined && !categoryId && !projectId && !casquette && patch.vue === view) ||
      (patch.projet !== undefined && patch.projet === projectId) ||
      (patch.categorie !== undefined && patch.categorie === categoryId));
  const countOf: Partial<Record<ConversationView, number>> = {
    important: counts.important,
    boite: counts.boite,
    "a-traiter": counts.aTraiter,
    suivis: followCount,
  };

  const messages = conversation?.messages ?? [];
  const importantView = view === "important" && !q && !categoryId && !projectId && !casquette;
  const [syncStates, latestCategories, suggested, threadSuggested] = await Promise.all([
    flagSyncStates(
      pool,
      messages.map((m) => m.itemId),
    ),
    messages.length ? effectiveCategories(pool, messages.at(-1)!.itemId) : Promise.resolve([]),
    importantView ? importantSuggestions(pool, today, { connectorId: account?.id }) : Promise.resolve([]),
    messages.length ? importantSuggestions(pool, today, { mailId: messages.at(-1)!.itemId }) : Promise.resolve([]),
  ]);
  // Portraits : par adresse exacte, et seulement si elle désigne une seule fiche.
  const conversationWith = (r: { folder: string; from: { address: string } | null; to: { address: string }[] }) =>
    r.folder === "sent" ? (r.to.length === 1 ? r.to[0]! : null) : r.from;
  const photos = await photosByEmail(pool, [
    ...messages.map((m) => m.from?.address),
    ...list.rows.map((r) => conversationWith(r)?.address),
  ]);
  const threadViews: ThreadMessageView[] = messages.map((m) => ({
    id: m.itemId,
    from: m.from,
    to: m.to.map(formatAddress).join(", "),
    cc: m.cc.map(formatAddress).join(", "),
    date: (m.sentAt ?? m.receivedAt).toISOString(),
    dateLabel: dateLabel.format(m.sentAt ?? m.receivedAt),
    isRead: m.isRead,
    hasHtml: Boolean(m.bodyHtml),
    text: m.bodyHtml ? null : m.bodyText,
    attachments: m.attachments.filter((a) => !a.inline).map((a) => ({ name: a.filename, type: a.mimeType, size: sizeLabel(a.size) })),
    removedRemotely: m.removedRemotely,
    sync: syncStates.get(m.itemId) ?? { state: "synced", error: null },
    outgoing: m.folder === "sent",
    photo: photos.get(m.from?.address.toLowerCase() ?? "") ?? null,
  }));
  const latest = messages.at(-1);
  const lastIncoming = [...messages].reverse().find((m) => m.folder !== "sent") ?? latest;
  const project = latest?.contextId ? projects.find((p) => p.id === latest.contextId) : undefined;
  const sections = (Object.keys(CATEGORY_SECTIONS) as (keyof typeof CATEGORY_SECTIONS)[]).map((id) => ({
    id,
    label: CATEGORY_SECTIONS[id],
    categories: categories.filter((c) => c.section === id).map(({ id: cid, label }) => ({ id: cid, label })),
  }));

  const targets = classifyTargets(projects, sections);
  const suggestionView = (s: ImportantSuggestion) => ({
    mailId: s.mailId,
    subject: s.subject,
    from: s.from,
    why: importantWhy(s, today),
    href: href({ fil: s.mailId }),
  });

  const navLink = (patch: { vue?: ConversationView; projet?: string; categorie?: string }, label: string, count?: number) => (
    <Link
      href={viewHref({ vue: patch.vue === "a-traiter" ? undefined : patch.vue, projet: patch.projet, categorie: patch.categorie })}
      aria-current={active(patch) ? "page" : undefined}
    >
      <span className="truncate">{label}</span>
      {count ? <span className="count">{count}</span> : null}
    </Link>
  );

  return (
    <div className="mail-workspace" data-open={conversation ? "yes" : "no"}>
      {conversation && <h1 className="sr mail-reading-title">Mails</h1>}
      <nav className="mail-nav" aria-label="Vues des mails">
        <div className="mail-nav-head">
          <h1 className="page-title">Mails</h1>
          {accounts.length > 1 && (
            <AccountSelect
              accounts={accounts.map(({ id, label }) => ({ id, label }))}
              current={account?.id ?? null}
              hrefs={Object.fromEntries([
                ["", href({ compte: undefined, fil: undefined })],
                ...accounts.map((a) => [a.id, href({ compte: a.id, fil: undefined })]),
              ])}
            />
          )}
        </div>
        <MailNavBody current={title}>
          <ul className="mail-nav-list">
            {PRIMARY.map((id) => (
              <li key={id}>{navLink({ vue: id }, CONVERSATION_VIEW_LABELS[id], countOf[id])}</li>
            ))}
          </ul>
          <RememberedDetails id="projets" className="mail-nav-group" defaultOpen summary="Projets">
            {projects.length === 0 ? (
              <p className="tiny muted">Aucun projet.</p>
            ) : (
              <ul className="mail-nav-list">
                {projects.map((p) => (
                  <li key={p.id}>{navLink({ projet: p.id }, p.label)}</li>
                ))}
              </ul>
            )}
          </RememberedDetails>
          <RememberedDetails id="categories" className="mail-nav-group" defaultOpen summary="Catégories">
            {sections.map((section) => (
              <RememberedDetails
                key={section.id}
                id={`categories-${section.id}`}
                className="mail-nav-subgroup"
                defaultOpen={section.categories.some((c) => c.id === categoryId)}
                summary={section.label}
              >
                <ul className="mail-nav-list">
                  {section.categories.map((c) => (
                    <li key={c.id}>{navLink({ categorie: c.id }, c.label)}</li>
                  ))}
                </ul>
              </RememberedDetails>
            ))}
          </RememberedDetails>
          <ul className="mail-nav-list">
            {SECONDARY.map((id) => (
              <li key={id}>{navLink({ vue: id }, CONVERSATION_VIEW_LABELS[id])}</li>
            ))}
            <li>
              <Link href="/engagements">
                <span className="truncate">Promesses et changements</span>
              </Link>
            </li>
          </ul>
          <p className="tiny mail-nav-foot">
            <Link href="/mails/digest">Digest des newsletters</Link> · <Link href="/reglages/mails">Boîtes branchées</Link>
          </p>
        </MailNavBody>
      </nav>

      <SplitPane
        view="mails"
        handle="liste"
        label="Largeur de la liste des mails"
        min={300}
        max={560}
        initial={380}
        saved={{ large: appearance.paneSizes["mails@large"], bureau: appearance.paneSizes["mails@bureau"] }}
        className="mail-split"
      >
        <section className="mail-list-col" aria-labelledby="vue-mails">
          <header className="mail-list-head">
            <h2 id="vue-mails" className="lbl">
              <span>{title}</span>
              <span>{followViews ? followViews[0]!.length : list.total}</span>
            </h2>
            {accounts.length > 0 && <NewMailButton />}
            <form className="mail-search" role="search" action="/mails">
              <label className="field">
                <span>Chercher dans les mails</span>
                <input className="input" type="search" name="q" defaultValue={q ?? ""} placeholder="Expéditeur, objet, contenu…" />
              </label>
              {account && <input type="hidden" name="compte" value={account.id} />}
              <button type="submit" className="btn">
                Chercher
              </button>
              {q && (
                <Link className="btn" href={href({ q: undefined, fil: undefined })}>
                  Effacer
                </Link>
              )}
            </form>
            {!followViews && (
              <div className="cluster mail-segments">
                <ScrollTabs label="Filtrer par lecture">
                  {(["tous", "lus", "non-lus"] as const).map((s) => (
                    <Link key={s} href={href({ segment: s === "tous" ? undefined : s })} aria-current={segment === s ? "page" : undefined}>
                      {s === "tous" ? "Tous" : s === "lus" ? "Lus" : "Non lus"}
                    </Link>
                  ))}
                </ScrollTabs>
                <Link className="btn small" href={href({ apercu: summaries ? undefined : "resume" })}>
                  {summaries ? "Résumé IA" : "Extrait"}
                  <span className="sr"> — passer {summaries ? "à l'extrait" : "au résumé IA"}</span>
                </Link>
              </div>
            )}
            {(account || casquette || segment !== "tous") && (
              <p className="tiny">
                Filtres actifs :{" "}
                {[
                  account?.label,
                  casquette && `casquette ${contexts.find((c) => c.id === casquette)?.label}`,
                  segment !== "tous" && (segment === "lus" ? "lus" : "non lus"),
                ]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                · <Link href={href({ compte: undefined, casquette: undefined, segment: undefined, fil: undefined })}>Réinitialiser</Link>
              </p>
            )}
          </header>
          {view === "brouillons" && compositions.length > 0 && (
            <section className="mail-compositions" aria-labelledby="nouveaux-mails-titre">
              <h3 id="nouveaux-mails-titre" className="lbl tiny">
                Nouveaux mails en cours
              </h3>
              <ul className="list">
                {compositions.map((c) => (
                  <li key={c.id} className="row">
                    <span className="truncate">
                      {c.subject.trim() || "Nouveau mail"}
                      <span className="tiny muted">
                        {" "}
                        ·{" "}
                        {c.status === "queued"
                          ? "en cours d'envoi"
                          : c.status === "failed"
                            ? "envoi en échec"
                            : `modifié ${formatDateTime(c.updatedAt)}`}
                      </span>
                    </span>
                    {c.status !== "queued" && <ResumeDraftButton id={c.id} label={c.subject.trim() || "Nouveau mail"} />}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {accounts.length === 0 ? (
            <Empty>
              Aucune boîte branchée. <Link href="/reglages/mails">Brancher Gmail, Google Workspace ou Outlook</Link>.
            </Empty>
          ) : followViews ? (
            <FollowupList
              open={followViews[0]!}
              closed={followViews[1]!}
              projects={projects.filter((p) => !p.archived_at).map((p) => ({ id: p.id, label: p.label }))}
              delays={follow![3]}
              fallback={DEFAULT_FOLLOWUP_DAYS}
            />
          ) : (
            <>
              {importantView && <ImportantSuggestions items={suggested.map(suggestionView)} />}
              <ConversationList
                rows={list.rows.map((r) => ({
                  ...r,
                  photo: photos.get(conversationWith(r)?.address.toLowerCase() ?? "") ?? null,
                  receivedAt: r.receivedAt.toISOString(),
                  snooze: r.snooze ? { until: r.snooze.until.toISOString(), back: r.snooze.back } : null,
                }))}
                today={today}
                selected={fil ?? null}
                summaries={summaries}
                base={href({ fil: undefined })}
                trashView={view === "corbeille" && !categoryId && !projectId && !casquette}
                spamView={view === "indesirables" && !q && !categoryId && !projectId && !casquette}
                snoozeChoices={choices}
                targets={targets}
                results={{ total: list.total, max: RESULTS_MAX, query: listQuery }}
                archiveLeaves={(view === "boite" || view === "a-traiter") && !q && !categoryId && !projectId && !casquette}
                empty={q ? "Aucun mail ne contient ces mots." : categoryId || projectId || casquette ? "Aucun mail ici." : EMPTY[view]}
              />
            </>
          )}
        </section>

        <section className="mail-reader" aria-label="Lecture">
          {!conversation || !latest ? (
            <div className="stack">
              <p className="mail-reader-empty">{fil ? "Ce fil n'existe plus." : "Sélectionne une conversation."}</p>
              {(categoryId === "commandes-colis" || parcels.length > 0) && (
                <section className="panel" aria-labelledby="colis-titre" id="colis">
                  <h2 id="colis-titre" className="lbl">
                    <span>Colis suivis</span>
                    <span>{parcels.length}</span>
                  </h2>
                  {parcels.length === 0 ? (
                    <Empty>Aucun colis en route ni retournable.</Empty>
                  ) : (
                    <ul className="list" style={{ gap: 10 }}>
                      {parcels.map((p) => (
                        <li key={p.itemId} className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                          <span>
                            <Link href={`/elements/${p.itemId}`}>{p.title}</Link>
                            <span className="mono tiny muted">
                              {" "}
                              · {STATUS[p.status]}
                              {p.expectedOn && p.status !== "delivered" ? ` · attendu ${formatDay(p.expectedOn)}` : ""}
                              {p.returnUntil && p.status === "delivered" ? ` · retour jusqu'au ${formatDay(p.returnUntil)}` : ""}
                            </span>
                            {p.trackingUrl && (
                              <>
                                {" "}
                                <a className="tiny" href={p.trackingUrl} target="_blank" rel="noopener noreferrer">
                                  Suivi
                                </a>
                              </>
                            )}
                          </span>
                          <span className="cluster">
                            <FicheButton fiche={`colis:${p.itemId}`} className="btn small" label={`Fenêtre du colis : ${p.title}`}>
                              Fenêtre
                            </FicheButton>
                            <ParcelStatus id={p.itemId} status={p.status} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>
          ) : (
            <article className="stack mail-thread" aria-labelledby="fil-titre">
              <header className="mail-thread-head">
                <div className="cluster mail-thread-tools">
                  <Link className="btn small mail-back" href={href({ fil: undefined })}>
                    <ButtonIcon name="back" />
                    Liste
                  </Link>
                  {lastIncoming && (
                    <Link className="btn small" href={`/mails/${lastIncoming.itemId}#reponse`}>
                      Répondre
                    </Link>
                  )}
                  <ConversationActions
                    latestId={latest.itemId}
                    mailIds={messages.map((m) => m.itemId)}
                    starredIds={messages.filter((m) => m.isStarred).map((m) => m.itemId)}
                    unreadIds={messages.filter((m) => !m.isRead && m.folder !== "sent").map((m) => m.itemId)}
                    inboxIds={messages.filter((m) => m.folder === "inbox").map((m) => m.itemId)}
                    inTrash={messages.every((m) => m.folder === "trash")}
                    snooze={snooze ? snooze.toISOString() : null}
                    snoozeChoices={choices}
                    archiveLeaves={(view === "boite" || view === "a-traiter") && !q && !categoryId && !projectId && !casquette}
                  />
                  <TransformButton key={(lastIncoming ?? latest).itemId} source={{ type: "mail", id: (lastIncoming ?? latest).itemId }} />
                  {/* Le dernier message est d'Alex : il peut demander à suivre la réponse après coup. */}
                  {latest.folder === "sent" && !followed && <FollowButton mailId={latest.itemId} />}
                  <Link className="btn small" href={`/mails/${latest.itemId}`}>
                    Plus
                    <span className="sr"> — ouvrir la page complète du mail (tri, tâches, liens)</span>
                  </Link>
                </div>
                <h2 id="fil-titre" className="mail-thread-title">
                  {conversation.subject || "(sans objet)"}
                </h2>
                <p className="tiny muted cluster">
                  <span>
                    {latest.accountLabel} · {messages.length} message{messages.length > 1 ? "s" : ""}
                  </span>
                  {project && (
                    <Tag kind="project" color={project.color}>
                      {project.label}
                    </Tag>
                  )}
                  {followed && !followView && (
                    <Link href={`/mails?vue=suivis&fil=${followed.mailId}`}>
                      Réponse attendue{followed.dueOn ? `, relance le ${formatDay(followed.dueOn)}` : ""}
                    </Link>
                  )}
                  {latestCategories.map((id) => (
                    <Tag key={id}>{categories.find((c) => c.id === id)?.label ?? id}</Tag>
                  ))}
                </p>
                <SenderTools
                  key={`outils/${(lastIncoming ?? latest).itemId}`}
                  mailId={(lastIncoming ?? latest).itemId}
                  spamIds={messages.filter((m) => !["sent", "drafts", "trash"].includes(m.folder)).map((m) => m.itemId)}
                  inSpam={messages.some((m) => m.folder === "spam")}
                  canUnsubscribe={Boolean(lastIncoming?.listUnsubscribe) && lastIncoming?.folder !== "spam"}
                  targets={targets}
                />
                <CategoryPicker key={latest.itemId} mailId={latest.itemId} sections={sections} current={latestCategories} />
              </header>
              <ImportantSuggestions key={`important/${latest.itemId}`} items={threadSuggested.map(suggestionView)} single />
              {conversation.older > 0 && (
                <p className="tiny muted" role="note">
                  {conversation.older} message{conversation.older > 1 ? "s" : ""} plus ancien{conversation.older > 1 ? "s" : ""} de ce fil
                  ne {conversation.older > 1 ? "sont" : "est"} pas affiché{conversation.older > 1 ? "s" : ""} ici : les 100 derniers
                  seulement.
                </p>
              )}
              <ThreadView
                key={`${conversation.connectorId}/${latest.itemId}`}
                messages={threadViews}
                initiallyOpen={[...initiallyExpanded(messages, uuid(params.message))]}
              />
            </article>
          )}
        </section>
      </SplitPane>
      <FicheHost kinds={["colis", "echeance", "mail", "tache", "projet"]} />
      <UndoBar
        key={undo?.group ?? "rien"}
        pending={undo ? { group: undo.group, until: undo.until.toISOString(), label: undo.label } : null}
      />
    </div>
  );
}
