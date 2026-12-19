import Link from "next/link";
import { Panel } from "@/components/hud";
import { SlackConnectForm } from "@/components/settings/slack-settings";
import { formatAgo } from "@/components/format";
import { SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { getConnector } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
export const metadata = { title: "Réglages des messages" };
export default async function MessageSettings() {
  await requireOwnerPage();
  const slack = await getConnector(getPool(), SLACK_CONNECTOR_ID);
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
      <Panel id="mac" title="Passerelle Mac" span={12}>
        <p>
          Depuis WhatsApp personnel, Messenger, Instagram ou LinkedIn, copie le texte puis ouvre{" "}
          <Link className="lnk" href="/messages?partage=WhatsApp">
            Ajouter un message
          </Link>
          . Tu peux aussi choisir un fichier exporté. Seul l’extrait confirmé est enregistré.{" "}
        </p>
        <h3>Relève automatique avec Beeper Desktop</h3>
        <p>
          Sur le Mac, configure les comptes personnels de ton choix dans Beeper. Dans{" "}
          <Link className="lnk" href="/reglages/raccourcis">
            Raccourcis iOS
          </Link>
          , crée un jeton « Messages ». Depuis le dossier SYLAS, lance <code>python3 mac/messages/releve.py</code>. Le terminal demande les
          deux jetons et les comptes à relever.
        </p>
        <p>
          Seuls les nouveaux textes privés entrants sont importés. Laisse Beeper et le terminal ouverts. Les suppressions et lectures ne
          sont pas répercutées. Arrête la relève avec Ctrl+C.
        </p>
      </Panel>
    </div>
  );
}
