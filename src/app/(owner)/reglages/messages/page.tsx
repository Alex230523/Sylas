import Link from "next/link";
import { Panel } from "@/components/hud";
import { SlackConnectForm } from "@/components/settings/slack-settings";
import { formatAgo } from "@/components/format";
import { SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { getConnector } from "@/connectors/store";
import { RelayDetails } from "@/components/messages/relay";
import { relayOverview } from "@/domains/messages/relay";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
export const metadata = { title: "Réglages des messages" };
export default async function MessageSettings() {
  await requireOwnerPage();
  const db = getPool();
  const [slack, relay] = await Promise.all([getConnector(db, SLACK_CONNECTOR_ID), relayOverview(db)]);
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
          Un agent du Mac lit dans Beeper Desktop les nouveaux textes privés entrants des comptes personnels choisis, toutes les deux
          minutes, et les dépose ici avec un jeton « Messages » créé dans{" "}
          <Link className="lnk" href="/reglages/raccourcis">
            Raccourcis iOS
          </Link>
          . Il ne marque rien comme lu et n&apos;envoie rien. L&apos;installation et la mise à jour se font dans le Terminal du Mac : voir{" "}
          <code>mac/messages/README.md</code>.
        </p>
      </Panel>
    </div>
  );
}
