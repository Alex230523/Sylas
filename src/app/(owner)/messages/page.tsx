import { contactOptions } from "@/domains/messages/links";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate } from "@/lib/time";
import Link from "@/components/link";
import { Empty } from "@/components/hud";
import { translationService } from "@/lib/env";
import { isModuleEnabled } from "@/lib/modules/settings";
import { requireOwnerPage } from "@/server/session";
import { ShareMessage } from "@/components/messages/share";
import { listShared } from "@/domains/messages/shared";
import { mergeWaiting, slackThreadLinks } from "@/domains/messages/slack-threads";
import { getPool, getKeyring } from "@/server/runtime";
import { getConnector } from "@/connectors/store";
import { SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { listSlackWaiting } from "@/domains/mail/slack";
import { fromSlack, fromThread } from "@/domains/messages/inbox";
import { accountNames, getThread, listThreads } from "@/domains/messages/threads";
import { MessageInbox } from "@/components/messages/inbox";
import { formatAgo } from "@/components/format";
import { RelayLine } from "@/components/messages/relay";
import { alertSettings, listAlertRules } from "@/domains/messages/alerts";
import { relayOverview } from "@/domains/messages/relay";
import { pageAppearance } from "@/server/appearance";
import { CHANNELS, inView, MESSAGE_VIEW_LABELS, MESSAGE_VIEWS, navCounts, type MessageView } from "@/domains/messages/inbox";
import { CATEGORY_SECTIONS, listCategories } from "@/domains/mail/categories";
import { isProjectContext } from "@/lib/contexts/projects";
import { RememberedDetails } from "@/components/mail/remembered-details";
import { MessagesLayout } from "@/components/messages/layout";
import { photosByName, photosOf } from "@/domains/crm/photos";
import { groupPortraits } from "@/domains/messages/portraits";
import { buildRecap, RECAP_PERIODS, type RecapPeriod } from "@/domains/messages/recap";

export const metadata = { title: "Messages" };
type Params = {
  contact?: string;
  partage?: string;
  vue?: string;
  plateforme?: string;
  projet?: string;
  categorie?: string;
  fil?: string;
  periode?: string;
  repondre?: string;
};

export default async function MessagesPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireOwnerPage();
  const db = getPool();
  const appearance = await pageAppearance();
  if (!(await isModuleEnabled(db, "messages"))) {
    return (
      <div className="stack">
        <h1 className="page-title">Messages</h1>
        <Empty>
          Le module Messages est coupé : Slack et la relève du Mac ne sont plus lus. <Link href="/reglages/modules">Le rallumer</Link>.
        </Empty>
      </div>
    );
  }
  const slack = await getConnector(db, SLACK_CONNECTOR_ID);
  const params = await searchParams;
  const { contact, partage } = params;
  const [rows, shared, threads, contacts, all, relay, categories, alerts, rules, accounts] = await Promise.all([
    slack?.enabled ? listSlackWaiting(db, { limit: 201 }) : Promise.resolve([]),
    listShared(db, getKeyring()),
    // Conversations durables du Mac et de Slack ; un message privé Slack en attente rejoint la ligne de la sienne (16A).
    listThreads(db, getKeyring(), { limit: 200 }),
    contactOptions(db),
    listContexts(db),
    relayOverview(db),
    listCategories(db),
    alertSettings(db),
    listAlertRules(db),
    accountNames(db),
  ]);
  // Un lien direct (message enregistré, recherche) peut viser une conversation plus ancienne que les 200 dernières.
  const direct = /^[0-9a-f-]{36}$/i.test(params.fil ?? "") ? params.fil!.toLowerCase() : null;
  if (direct && !threads.threads.some((t) => t.id === direct)) {
    const older = await getThread(db, getKeyring(), direct);
    if (older && !older.excluded) threads.threads.push(older);
  }
  const contexts = all.filter((c) => !c.archived_at).map(({ id, label }) => ({ id, label }));
  const names = new Map(contacts.map((c) => [c.id, c.label]));
  // Portrait d'une conversation directe reliée à une fiche ; jamais pour une conversation privée ou un groupe.
  const [photos, portraits] = await Promise.all([
    photosOf(db, [...rows.map((r) => r.personId), ...threads.threads.map((t) => t.personId)]),
    groupPortraits(
      db,
      getKeyring(),
      threads.threads.filter((t) => t.kind !== "direct" && !t.privateMode).map((t) => t.id),
    ),
  ]);
  // Mosaïque d'un groupe : la photo d'un auteur quand une seule fiche porte son nom ; sinon son initiale.
  const faces = await photosByName(db, [...portraits.values()].flat());
  const facesOf = (members: string[] | undefined) => {
    const found = Object.fromEntries((members ?? []).flatMap((m) => (faces.has(m) ? [[m, faces.get(m)!]] : [])));
    return Object.keys(found).length ? found : undefined;
  };
  const teamUrl = (slack?.config as { teamUrl?: unknown } | undefined)?.teamUrl;
  const slackLinks =
    typeof teamUrl === "string" && teamUrl.startsWith("https://")
      ? await slackThreadLinks(
          db,
          getKeyring(),
          teamUrl,
          threads.threads.filter((t) => t.source === "slack").map((t) => t.id),
        )
      : new Map<string, string>();
  const conversations = threads.threads.map((t) => {
    const row = fromThread(t);
    return { ...row, link: slackLinks.get(t.id) ?? row.link };
  });
  const items = [...mergeWaiting(rows, conversations, fromSlack), ...shared]
    .sort((a, b) => b.received - a.received)
    .map((row) => ({
      ...row,
      account: accounts.get(row.accountId ?? ""),
      person: names.get(row.personId ?? ""),
      photo: row.kind === "dm" && !row.privateMode ? photos.get(row.personId ?? "") : undefined,
      members: portraits.get(row.threadId ?? ""),
      memberPhotos: facesOf(portraits.get(row.threadId ?? "")),
      context: contexts.find((c) => c.id === row.contextId)?.label,
      otherContexts: row.otherProjects?.flatMap((id) => contexts.find((c) => c.id === id)?.label ?? []),
      age: formatAgo(new Date(row.received)),
    }));
  // Le menu (MSG5) : une vue, puis une plateforme, un projet existant ou une catégorie ; les compteurs comptent
  // chaque conversation une fois, sur tout ce qui est relevé (pas seulement la vue affichée).
  const projects = all.filter((c) => !c.archived_at && isProjectContext(c));
  const view: MessageView = (MESSAGE_VIEWS as readonly string[]).includes(params.vue ?? "") ? (params.vue as MessageView) : "tous";
  const platform = (CHANNELS as readonly string[]).includes(params.plateforme ?? "") ? params.plateforme : undefined;
  const projectId = projects.find((p) => p.id === params.projet)?.id;
  const categoryId = categories.find((c) => c.id === params.categorie)?.id;
  const filter = { view, platform, projectId, categoryId };
  const visible = items.filter(
    // Un lien direct ouvre aussi une conversation archivée.
    (row) => inView(row, filter) || (params.fil !== undefined && row.threadId === params.fil),
  );
  const shown = visible.slice(0, 200);
  const wanted = direct ? visible.find((row) => row.threadId === direct) : undefined;
  if (wanted && !shown.includes(wanted)) shown.push(wanted);
  const counts = navCounts(items);
  const pinned = items.filter((r) => r.pinned && !r.archived);
  const archived = items.filter((r) => r.archived).length;
  const muted = items.filter((r) => r.muted && !r.archived).length;
  const href = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v);
    const qs = next.toString();
    return qs ? `/messages?${qs}` : "/messages";
  };
  const isActive = (patch: { vue?: string; plateforme?: string; projet?: string; categorie?: string }) =>
    (patch.vue ?? "tous") === view && patch.plateforme === platform && patch.projet === projectId && patch.categorie === categoryId;
  const navLink = (patch: { vue?: string; plateforme?: string; projet?: string; categorie?: string }, label: string, count?: number) => (
    <Link href={href(patch)} aria-current={isActive(patch) ? "page" : undefined}>
      <span className="truncate">{label}</span>
      {count ? (
        <span className="count" aria-label={`${count} non lu${count > 1 ? "s" : ""}`}>
          {count}
        </span>
      ) : null}
    </Link>
  );
  const sections = (Object.keys(CATEGORY_SECTIONS) as (keyof typeof CATEGORY_SECTIONS)[]).map((id) => ({
    id,
    section: CATEGORY_SECTIONS[id],
    categories: categories.filter((c) => c.section === id).map(({ id: cid, label }) => ({ id: cid, label })),
  }));
  const platforms = CHANNELS.filter((c) => items.some((i) => i.channel === c));
  const filtered = view !== "tous" || platform || projectId || categoryId;
  // MSG6 : le résumé, calculé ici une fois ; l'écran le fige au premier affichage.
  const period: RecapPeriod = (RECAP_PERIODS as readonly string[]).includes(params.periode ?? "")
    ? (params.periode as RecapPeriod)
    : "depuis";
  const recap = await buildRecap(db, getKeyring(), { period, slack: rows });
  const labelOf = (id: string | null) => (id ? (contexts.find((c) => c.id === id)?.label ?? null) : null);
  const recapView = {
    ...recap,
    from: recap.from.toISOString(),
    until: recap.until.toISOString(),
    cards: recap.cards.map((c) => ({
      key: c.key,
      kind: c.kind,
      threadId: c.threadId,
      title: c.title,
      photo: items.find((i) => i.key === c.key)?.photo ?? null,
      members: items.find((i) => i.key === c.key)?.members ?? [],
      memberPhotos: items.find((i) => i.key === c.key)?.memberPhotos,
      platform: c.platform,
      group: c.group,
      lastAt: c.lastAt.toISOString(),
      incoming: c.incoming,
      authors: c.authors,
      context: labelOf(c.contextId),
      categories: c.categories.map((id) => categories.find((x) => x.id === id)?.label ?? id),
      excerpts: c.excerpts.map((x) => ({ ...x, at: x.at.toISOString() })),
      answered: c.answered,
      mention: c.mention,
      channel: c.channel,
      decision: c.decision,
      changes: c.changes.map((x) => ({ entryId: x.entryId, summary: x.summary })),
      demands: c.demands.map((d) => ({
        entryId: d.entryId,
        author: d.author,
        text: d.text,
        to: d.to,
        date: d.date,
        vague: d.vague,
        state: d.state,
      })),
      entryIds: c.entryIds,
      read: c.read,
    })),
  };
  const menu = (
    <nav className="mail-nav messages-nav" aria-label="Vues des messages">
      <ul className="mail-nav-list">
        {MESSAGE_VIEWS.filter((v) => v !== "sans-classement" && v !== "archivees" && v !== "sourdine").map((v) => (
          <li key={v}>{navLink({ vue: v === "tous" ? undefined : v }, MESSAGE_VIEW_LABELS[v], counts.views[v])}</li>
        ))}
      </ul>
      {pinned.length > 0 && (
        <RememberedDetails id="messages-epinglees" className="mail-nav-group" defaultOpen summary="Épinglées">
          <ul className="mail-nav-list">
            {pinned.map((p) => (
              <li key={p.key}>
                <Link href={`/messages?fil=${p.threadId}`}>
                  <span className="truncate">📌 {p.person || p.sender}</span>
                </Link>
              </li>
            ))}
          </ul>
        </RememberedDetails>
      )}
      <RememberedDetails id="messages-plateformes" className="mail-nav-group" defaultOpen summary="Plateformes">
        <ul className="mail-nav-list">
          {platforms.map((c) => (
            <li key={c}>{navLink({ plateforme: c }, c, counts.platforms[c])}</li>
          ))}
        </ul>
      </RememberedDetails>
      <RememberedDetails id="messages-projets" className="mail-nav-group" defaultOpen summary="Projets">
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
      <RememberedDetails id="messages-categories" className="mail-nav-group" summary="Catégories">
        {sections.map((section) => (
          <RememberedDetails
            key={section.id}
            id={`messages-categories-${section.id}`}
            className="mail-nav-subgroup"
            defaultOpen={section.categories.some((c) => c.id === categoryId)}
            summary={section.section}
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
        <li>{navLink({ vue: "sans-classement" }, MESSAGE_VIEW_LABELS["sans-classement"])}</li>
        <li>
          <Link href="/messages/enregistres">
            <span className="truncate">Messages enregistrés</span>
          </Link>
        </li>
        <li>
          <Link href="/engagements">
            <span className="truncate">Promesses et changements</span>
          </Link>
        </li>
        {(muted > 0 || view === "sourdine") && <li>{navLink({ vue: "sourdine" }, MESSAGE_VIEW_LABELS.sourdine)}</li>}
        {(archived > 0 || view === "archivees") && <li>{navLink({ vue: "archivees" }, MESSAGE_VIEW_LABELS.archivees)}</li>}
      </ul>
    </nav>
  );

  return (
    <div className="stack">
      <div className="cluster">
        <h1 className="page-title">Messages</h1>
        <Link className="btn" href="/reglages/messages">
          Réglages des messages
        </Link>
      </div>
      <p className="soft">
        {!slack
          ? "Branche Slack pour retrouver tes messages privés et mentions en attente."
          : !slack.enabled
            ? "Slack est désactivé."
            : slack.status === "needs_auth"
              ? "Slack doit être réautorisé."
              : slack.last_error
                ? "Échec de la dernière synchronisation Slack. Vérifie les réglages."
                : slack.last_success_at
                  ? "Slack · Dernière synchronisation " + formatAgo(slack.last_success_at)
                  : "Slack · Première synchronisation en attente."}
      </p>
      {relay.state !== "never" && <RelayLine relay={relay} />}
      <ShareMessage source={partage} />
      {items.length > 200 && <p>Recherche limitée aux 200 éléments les plus récents.</p>}
      <MessagesLayout menu={menu}>
        {filtered && (
          <p className="tiny">
            Vue :{" "}
            <strong>
              {platform ??
                (projectId
                  ? projects.find((p) => p.id === projectId)?.label
                  : categoryId
                    ? categories.find((c) => c.id === categoryId)?.label
                    : MESSAGE_VIEW_LABELS[view])}
            </strong>{" "}
            · {visible.length} conversation{visible.length > 1 ? "s" : ""} · <Link href="/messages">Tout afficher</Link>
          </p>
        )}
        <MessageInbox
          key={(contact ?? "") + "/" + JSON.stringify(filter) + "/" + (params.fil ?? "") + "/" + period}
          items={shown}
          // Un lien direct (Contacts, épinglées) ouvre la conversation : c'est une ouverture volontaire.
          initialSelected={direct ? `thread/${direct}` : undefined}
          recap={filtered ? undefined : recapView}
          relay={{
            lastSeen: relay.lastSeen ? relay.lastSeen.toISOString() : null,
            late: relay.state === "late" || relay.state === "stopped",
          }}
          categoryOptions={sections.map(({ section, categories: list }) => ({ section, categories: list }))}
          contacts={contacts}
          contexts={contexts}
          projects={projects.map(({ id, label }) => ({ id, label }))}
          today={localDate()}
          contact={contact}
          gestures={alerts.gestures}
          alerts={Object.fromEntries(
            rules.filter((r) => r.scope === "conversation").map((r) => [r.target, r.throughQuiet ? "always" : r.mode]),
          )}
          replyFirst={params.repondre === "1"}
          translator={translationService() !== undefined}
          paneSizes={{ large: appearance.paneSizes["messages@large"], bureau: appearance.paneSizes["messages@bureau"] }}
        />
      </MessagesLayout>
    </div>
  );
}
