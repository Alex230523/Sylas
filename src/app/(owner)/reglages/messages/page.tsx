import Link from "next/link";
import { Panel } from "@/components/hud";
import { SlackConnectForm } from "@/components/settings/slack-settings";
import { formatAgo } from "@/components/format";
import { SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { getConnector } from "@/connectors/store";
import { RelayDetails } from "@/components/messages/relay";
import { relayOverview } from "@/domains/messages/relay";
import { getKeyring, getPool } from "@/server/runtime";
import { listThreads } from "@/domains/messages/threads";
import { ThreadInventory } from "@/components/messages/thread-inventory";
import { requireOwnerPage } from "@/server/session";
export const metadata = { title: "Réglages des messages" };
export default async function MessageSettings() {
  await requireOwnerPage();
  const db = getPool();
  const [slack, relay, threads] = await Promise.all([
    getConnector(db, SLACK_CONNECTOR_ID),
    relayOverview(db),
    listThreads(db, getKeyring(), { includeExcluded: true, limit: 200 }),
  ]);
  const inventory = threads.threads.map((t) => ({
    id: t.id,
    platform: t.platform,
    kind: t.kind,
    title: t.title,
    excluded: t.excluded,
    privateMode: t.privateMode,
    entries: t.entries,
    lastMessage: t.lastMessageAt ? formatAgo(t.lastMessageAt) : null,
    history: t.historyComplete
      ? "historique complet"
      : t.oldestSeenAt
        ? `historique depuis le ${t.oldestSeenAt.toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" })}, rattrapage en cours`
        : "historique partiel",
  }));
  return (
    <div className="stack">
      <Link className="lnk" href="/messages">
        ← Messages
      </Link>
      <h1 className="page-title">Réglages des messages</h1>
      <p className="page-intro">
        Slack relève les messages privés et mentions sans réponse toutes les dix minutes. Après le premier relevé, SYLAS regroupe les
        nouveautés en une alerte par relevé, sans extrait de message. Tu peux autoriser le nom du contact et le contexte pour chaque
        conversation privée.
        <Link href="/reglages/notifications" className="lnk">
          Configurer les notifications iPhone
        </Link>
      </p>
      <Panel id="slack" title="Slack" span={12}>
        {slack && (
          <p className="tiny mono muted" style={{ marginBottom: 12 }}>
            {slack.label} · {slack.status === "needs_auth" ? "à réautoriser" : `relu ${formatAgo(slack.last_success_at)}`}
            {slack.last_error && ` · ${slack.last_error}`}
          </p>
        )}
        <SlackConnectForm connected={Boolean(slack)} />
      </Panel>
      <Panel id="mac" title="Partager un message à la main" span={12}>
        <p>
          Depuis WhatsApp personnel, Messenger, Instagram ou LinkedIn, copie le texte puis ouvre{" "}
          <Link className="lnk" href="/messages?partage=WhatsApp">
            Ajouter un message
          </Link>
          . Tu peux aussi choisir un fichier exporté. Seul l’extrait confirmé est enregistré.{" "}
        </p>
      </Panel>
      <Panel id="releve" title="Relève automatique (Beeper sur le Mac)" span={12}>
        <RelayDetails relay={relay} />
        <p>
          Un agent du Mac lit dans Beeper Desktop les conversations des comptes personnels choisis, toutes les deux minutes, et les dépose
          ici avec un jeton « Messages » créé dans{" "}
          <Link className="lnk" href="/reglages/raccourcis">
            Raccourcis iOS
          </Link>
          . Il ne marque rien comme lu et n&apos;envoie rien. Depuis la version 2 de la relève, il garde les deux sens (tes réponses, même
          écrites depuis le téléphone) et les groupes, puis remonte l&apos;historique peu à peu. L&apos;installation et la mise à jour se
          font dans le Terminal du Mac : voir <code>mac/messages/README.md</code>.
        </p>
      </Panel>
      <Panel id="conversations" title="Conversations relevées" span={12}>
        <p className="soft">
          Tous les groupes et conversations des comptes activés sont relevés, y compris les nouveaux. Exclure une conversation arrête sa
          relève, même si elle change de nom ; le mode privé la retire des aperçus, de la recherche et des synthèses. Rien n&apos;est jamais
          supprimé dans l&apos;application d&apos;origine.
        </p>
        <ThreadInventory rows={inventory} />
        {threads.next && <p className="tiny muted">Les 200 conversations les plus récentes sont affichées.</p>}
      </Panel>
    </div>
  );
}
