import { contactOptions } from "@/domains/messages/links";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate } from "@/lib/time";
import Link from "next/link";
import { Empty } from "@/components/hud";
import { isModuleEnabled } from "@/lib/modules/settings";
import { requireOwnerPage } from "@/server/session";
import { ShareMessage } from "@/components/messages/share";
import { listShared } from "@/domains/messages/shared";
import { getPool, getKeyring } from "@/server/runtime";
import { getConnector } from "@/connectors/store";
import { SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { listSlackWaiting } from "@/domains/mail/slack";
import { fromSlack, fromThread } from "@/domains/messages/inbox";
import { listThreads } from "@/domains/messages/threads";
import { MessageInbox } from "@/components/messages/inbox";
import { formatAgo } from "@/components/format";
import { RelayLine } from "@/components/messages/relay";
import { relayOverview } from "@/domains/messages/relay";
import { pageAppearance } from "@/server/appearance";

export const metadata = { title: "Messages" };
export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ contact?: string; partage?: string }> }) {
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
  const { contact, partage } = await searchParams;
  const [rows, shared, threads, contacts, all, relay] = await Promise.all([
    slack?.enabled ? listSlackWaiting(db, { limit: 201 }) : Promise.resolve([]),
    listShared(db, getKeyring()),
    // Conversations durables relevées par le Mac (contrat 2). Celles de Slack attendent l'écran du fil (étape 05) :
    // leurs messages en attente sont déjà ici par « slack_waiting », une seconde ligne ferait doublon.
    listThreads(db, getKeyring(), { limit: 200, source: "beeper" }),
    contactOptions(db),
    listContexts(db),
    relayOverview(db),
  ]);
  const contexts = all.filter((c) => !c.archived_at).map(({ id, label }) => ({ id, label }));
  const names = new Map(contacts.map((c) => [c.id, c.label]));
  const items = [...rows.map(fromSlack), ...threads.threads.map(fromThread), ...shared]
    .sort((a, b) => b.received - a.received)
    .map((row) => ({
      ...row,
      person: names.get(row.personId ?? ""),
      context: contexts.find((c) => c.id === row.contextId)?.label,
      age: formatAgo(new Date(row.received)),
    }));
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
      {
        <MessageInbox
          key={contact ?? ""}
          items={items.slice(0, 200)}
          contacts={contacts}
          contexts={contexts}
          today={localDate()}
          contact={contact}
          paneSizes={{ large: appearance.paneSizes["messages@large"], bureau: appearance.paneSizes["messages@bureau"] }}
        />
      }
    </div>
  );
}
