import Link from "@/components/link";
import { Panel, StatusDot, LinkButton } from "@/components/hud";
import { SlackChannels, SlackConnectForm } from "@/components/settings/slack-settings";
import { formatAgo } from "@/components/format";
import { slackConfigSchema } from "@/connectors/slack";
import { SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { getConnector } from "@/connectors/store";
import { RelayDetails } from "@/components/messages/relay";
import { RelayCatchup } from "@/components/messages/relay-catchup";
import { readCatchup, relayOverview, relaySupportsCatchup } from "@/domains/messages/relay";
import { getKeyring, getPool } from "@/server/runtime";
import { listThreads } from "@/domains/messages/threads";
import { ThreadInventory } from "@/components/messages/thread-inventory";
import { SettingsAdvanced, SettingsStage } from "@/components/settings/stages";
import { requireOwnerPage } from "@/server/session";
import { AlertPreview, AlertRules, AlertSettingsForm, GestureSettings, QuietPeriods } from "@/components/settings/message-alerts";
import { TranslationTry } from "@/components/settings/message-translation";
import { MessageDiagnostic } from "@/components/settings/message-diagnostic";
import type { RuleScope } from "@/domains/messages/alert-rules";
import { alertSettings, listAlertRules, listQuietPeriods, quietNow } from "@/domains/messages/alerts";
import { messagesDiagnostic } from "@/domains/messages/diagnostic";
import { contactOptions } from "@/domains/messages/links";
import { transcriptOverview } from "@/domains/messages/transcripts";
import { transcriptionService } from "@/lib/env";
import { THREAD_PLATFORMS } from "@/domains/messages/threads";
import { translationService } from "@/lib/env";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";

export const metadata = { title: "Réglages des messages" };
export default async function MessageSettings() {
  await requireOwnerPage();
  const db = getPool();
  const [slack, relay, threads, alerts, rules, periods, quiet, diagnostic, contacts, contexts, voices, catchup] = await Promise.all([
    getConnector(db, SLACK_CONNECTOR_ID),
    relayOverview(db),
    listThreads(db, getKeyring(), { includeExcluded: true, limit: 200 }),
    alertSettings(db),
    listAlertRules(db),
    listQuietPeriods(db),
    quietNow(db),
    messagesDiagnostic(db),
    contactOptions(db),
    listContexts(db),
    transcriptOverview(db),
    readCatchup(db),
  ]);
  const engine = transcriptionService();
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
  const threadOptions = threads.threads
    .filter((t) => !t.excluded)
    .map((t) => ({ id: t.id, label: `${t.title ?? "Conversation"} (${t.platform}${t.privateMode ? ", privée" : ""})` }));
  const targets: Record<RuleScope, { id: string; label: string }[]> = {
    conversation: threadOptions,
    contact: contacts,
    projet: contexts.filter((c) => !c.archived_at && isProjectContext(c)).map((c) => ({ id: c.id, label: c.label })),
    plateforme: THREAD_PLATFORMS.map((id) => ({ id, label: id })),
  };
  const ruleRows = rules.map((r) => ({
    id: r.id,
    scope: r.scope,
    target: r.target,
    label: targets[r.scope].find((t) => t.id === r.target)?.label ?? "Cible archivée ou plus ancienne",
    choice: r.throughQuiet ? ("always" as const) : r.mode,
  }));
  const diagnosticRows = diagnostic.map(({ lastSuccess, history, ...r }) => ({
    ...r,
    lastSuccess: lastSuccess ? formatAgo(lastSuccess) : "inconnue",
    delay:
      r.lateMinutes === null
        ? "inconnu"
        : r.lateMinutes === 0
          ? "aucun"
          : r.lateMinutes < 120
            ? `${r.lateMinutes} min`
            : `${Math.round(r.lateMinutes / 60)} h`,
    history: history.complete
      ? "complet"
      : history.since
        ? `depuis le ${history.since.toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" })}, encore partiel`
        : "inconnu",
  }));
  return (
    <div className="stack">
      <LinkButton href="/messages" icon="back">
        Messages
      </LinkButton>
      <h1 className="page-title">Réglages des messages</h1>
      <p className="page-intro">
        Slack relève les messages privés et mentions sans réponse toutes les dix minutes. Après le premier relevé, SYLAS regroupe les
        nouveautés de Slack en une alerte, sans extrait de message. Tu peux autoriser le nom du contact et le contexte pour chaque
        conversation privée. <Link href="/reglages/notifications">Configurer les notifications iPhone</Link>.
      </p>
      <SettingsStage stage="etat">
        <Panel id="etat" title="État des plateformes" span={12}>
          <MessageDiagnostic rows={diagnosticRows} slackId={slack?.enabled ? slack.id : null} />
        </Panel>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel id="slack" title="Slack" span={12}>
          {slack && (
            <p className="tiny mono muted" style={{ marginBottom: 12 }}>
              {slack.label} · {slack.status === "needs_auth" ? "à réautoriser" : `relu ${formatAgo(slack.last_success_at)}`}
              {slack.last_error && ` · ${slack.last_error}`}
            </p>
          )}
          {slack && <SlackChannels channels={slackConfigSchema.shape.channels.safeParse(slack.config.channels).data} />}
          <SlackConnectForm connected={Boolean(slack)} />
        </Panel>
        <Panel id="releve" title="Relève automatique (Beeper sur le Mac)" span={12}>
          <RelayDetails relay={relay} />
          {relay.state !== "never" && <RelayCatchup catchup={catchup} supported={relaySupportsCatchup(relay.report?.version)} />}
          <p>
            Un agent du Mac lit dans Beeper Desktop les conversations des comptes personnels choisis, toutes les deux minutes, et les dépose
            ici avec un jeton « Messages » créé dans <Link href="/reglages/raccourcis">Raccourcis iOS</Link>. Il ne marque rien comme lu et
            n&apos;envoie rien. Depuis la version 2 de la relève, il garde les deux sens (tes réponses, même écrites depuis le téléphone) et
            les groupes, puis remonte l&apos;historique peu à peu. L&apos;installation et la mise à jour se font dans le Terminal du Mac :
            voir <code>mac/messages/README.md</code>.
          </p>
        </Panel>
        <Panel id="mac" title="Partager un message à la main" span={12}>
          <p>
            Depuis WhatsApp personnel, Messenger, Instagram ou LinkedIn, copie le texte puis ouvre{" "}
            <Link href="/messages?partage=WhatsApp">Ajouter un message</Link>. Tu peux aussi choisir un fichier exporté. Seul l’extrait
            confirmé est enregistré.{" "}
          </p>
        </Panel>
        <Panel
          id="vocaux"
          title="Transcription des vocaux"
          aside={<StatusDot status={engine ? "ok" : "warning"} label={engine ? "Réglée" : "À installer"} />}
          span={12}
        >
          <p>
            Un vocal que tu demandes avec « Écouter » est aussi écrit, par un moteur installé sur la machine de SYLAS. Ni le son ni le texte
            n&apos;en sortent. SYLAS ne va jamais chercher un ancien vocal pour le transcrire, et laisse de côté les conversations privées.
          </p>
          {engine ? (
            <ul className="list" style={{ gap: 6 }}>
              <li className="row">
                <span>Modèle</span>
                <span className="mono tiny">{engine.model}</span>
              </li>
              <li className="row">
                <span>Vocaux transcrits</span>
                <span className="mono tiny">{voices.ready}</span>
              </li>
              <li className="row">
                <span>Sans parole reconnue</span>
                <span className="mono tiny">{voices.empty}</span>
              </li>
              <li className="row">
                <span>En échec</span>
                <span className="mono tiny">{voices.failed}</span>
              </li>
              <li className="row">
                <span>En attente du moteur</span>
                <span className="mono tiny">{voices.waiting}</span>
              </li>
            </ul>
          ) : (
            <p className="tiny soft">
              Pour l&apos;installer : profil Docker « vocaux », runbook « Transcription des vocaux ». Gratuit, environ 600 Mo à télécharger
              une fois.
            </p>
          )}
        </Panel>
        <Panel id="traduction" title="Traduction" span={12}>
          {translationService() ? (
            <>
              <p>
                Le traducteur local lit le néerlandais, l&apos;anglais et l&apos;allemand. Dans une conversation, « Traduire ce fil » ou «
                Traduire » sur un message montre le français, avec l&apos;original à un appui. Rien ne sort de cette machine, et aucune
                traduction n&apos;est enregistrée.
              </p>
              <TranslationTry />
            </>
          ) : (
            <p className="soft">
              Pas installé. SYLAS peut traduire les messages sur cette machine, gratuitement et sans Internet : voir{" "}
              <code>docs/runbooks/traduction-des-messages.md</code>.
            </p>
          )}
        </Panel>
      </SettingsStage>
      <SettingsStage stage="comportement">
        <Panel id="alertes" title="Alertes" span={12}>
          <AlertSettingsForm
            defaultMode={alerts.defaultMode}
            detailed={alerts.detailed}
            fields={alerts.fields}
            quietInEvents={alerts.quietInEvents}
          />
        </Panel>
        <Panel id="regles" title="Règles d'alerte" aside={<b>{ruleRows.length}</b>} span={12}>
          <AlertRules rules={ruleRows} targets={targets} />
          {threadOptions.length > 0 && (
            <>
              <hr className="divider" />
              <AlertPreview threads={threadOptions} />
            </>
          )}
        </Panel>
        <Panel id="tranquillite" title="Périodes de tranquillité" aside={<b>{periods.length}</b>} span={12}>
          <QuietPeriods periods={periods} now={quiet} />
        </Panel>
        <Panel id="gestes" title="Gestes" span={12}>
          <GestureSettings gestures={alerts.gestures} />
        </Panel>
      </SettingsStage>
      <SettingsAdvanced summary={`Conversations relevées (${inventory.length}) : exclure une conversation, mode privé`}>
        <Panel id="conversations" title="Conversations relevées" span={12}>
          <p className="soft">
            Tous les groupes et conversations des comptes activés sont relevés, y compris les nouveaux. Exclure une conversation arrête sa
            relève, même si elle change de nom ; le mode privé la retire des aperçus, de la recherche et des synthèses. Rien n&apos;est
            jamais supprimé dans l&apos;application d&apos;origine.
          </p>
          <ThreadInventory rows={inventory} />
          {threads.next && <p className="tiny muted">Les 200 conversations les plus récentes sont affichées.</p>}
        </Panel>
      </SettingsAdvanced>
    </div>
  );
}
