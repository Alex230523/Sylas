import { DialogButton } from "@/components/add-menu";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { Panel, LinkButton } from "@/components/hud";
import { ConnectMailbox, MailAccountCard, OAuthAppForm } from "@/components/settings/mail-settings";
import { listContexts } from "@/lib/contexts/contexts";
import { publicUrl } from "@/lib/env";
import { listOAuthApps } from "@/connectors/oauth";
import { listMailAccounts } from "@/domains/mail/inbox";
import { listSenderContexts } from "@/domains/mail/senders";
import { SenderContextList } from "@/components/mail/sender-context";
import { BlockedSenders, MailRules } from "@/components/mail/sender-rules";
import { formatDateTime } from "@/components/format";
import { listBlockedSenders } from "@/domains/mail/blocked";
import { oldMails } from "@/domains/mail/old-mails";
import { OldMails } from "@/components/settings/mail-old";
import { localDate } from "@/lib/time";
import { listRules } from "@/domains/mail/rules";
import { MailSignatures } from "@/components/settings/mail-signatures";
import { WritingStyles } from "@/components/settings/writing-styles";
import { listStyles, styleScopes } from "@/domains/writing/style";
import { listSignatures } from "@/domains/mail/signatures";
import { isProjectContext } from "@/lib/contexts/projects";
import { getPool } from "@/server/runtime";
import { SettingsAdvanced, SettingsStage } from "@/components/settings/stages";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Réglages des mails" };

/**
 * Réglages › Mails (ADR 0018) : les deux applications OAuth (une fois), puis
 * chaque boîte (Gmail du club, Workspace de Prêt, Outlook perso). Pas à pas :
 * docs/runbooks/brancher-gmail.md et brancher-outlook.md.
 */
export default async function MailSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ branche?: string; erreur?: string; reconfirmer?: string }>;
}) {
  await requireOwnerPage();
  const { branche, erreur, reconfirmer } = await searchParams;
  const pool = getPool();
  const [apps, accounts, contexts, senders, signatures, rules, blocked, styles, scopes, old] = await Promise.all([
    listOAuthApps(pool),
    listMailAccounts(pool),
    listContexts(pool),
    listSenderContexts(pool),
    listSignatures(pool),
    listRules(pool),
    listBlockedSenders(pool),
    listStyles(pool),
    styleScopes(pool),
    oldMails(pool, localDate()),
  ]);
  const projects = contexts.filter((c) => !c.archived_at && isProjectContext(c)).map((c) => ({ id: c.id, label: c.label }));
  const activeContexts = contexts.filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }));
  const redirectUri = new URL("/api/mail/oauth/retour", publicUrl()).href;
  const ready = {
    google: apps.some((a) => a.provider === "google" && a.configured),
    microsoft: apps.some((a) => a.provider === "microsoft" && a.configured),
  };

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Mails</h1>
        <p className="page-intro">
          SYLAS lit tes boîtes avec ton autorisation (OAuth) et n&apos;envoie rien sans ton clic. Les jetons sont chiffrés ; tu peux les
          retirer à tout moment, ici ou chez Google et Microsoft.
        </p>
      </div>
      {branche && (
        <p role="status" className="alert">
          Boîte branchée : la première lecture commence dans la minute (les mails des 7 derniers jours passent par le tri).
        </p>
      )}
      {erreur && (
        <p role="alert" className="alert" data-tone="critical">
          Branchement interrompu : {erreur}.
        </p>
      )}
      {erreur && reconfirmer && <ReconfirmIdentity label="Reconfirmer mon identité" />}
      <SettingsStage stage="etat">
        <section className="panel s12" aria-labelledby="boites">
          <h2 id="boites" className="lbl">
            <span>Boîtes branchées</span>
            <span>{accounts.length}</span>
          </h2>
          {accounts.length === 0 ? (
            <p className="empty">Aucune boîte pour l&apos;instant.</p>
          ) : (
            <div className="stack" style={{ gap: 20 }}>
              {accounts.map((a) => (
                <MailAccountCard
                  key={a.id}
                  contexts={activeContexts}
                  account={{
                    id: a.id,
                    label: a.label,
                    provider: a.provider,
                    address: a.address,
                    contextId: a.contextId,
                    enabled: a.enabled,
                    status: a.status,
                    lastSuccessAt: a.lastSuccessAt?.toISOString() ?? null,
                    lastError: a.lastError,
                    triage: a.triage,
                    archiveSinceMonths: a.archiveSinceMonths,
                    messages: a.messages,
                  }}
                />
              ))}
            </div>
          )}
        </section>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel id="brancher" title="Brancher une boîte" span={12}>
          {ready.google || ready.microsoft ? (
            <div className="cluster">
              <DialogButton label="Brancher une boîte" className="btn primary" title="Brancher une boîte" wide>
                <ConnectMailbox ready={ready} contexts={activeContexts} />
              </DialogButton>
              <span className="tiny soft">
                Gmail, Google Workspace ou Outlook. SYLAS t&apos;envoie chez le fournisseur pour autoriser la lecture.
              </span>
            </div>
          ) : (
            <p className="soft">Enregistre d&apos;abord l&apos;application Google ou Microsoft, plus bas dans « Avancé ».</p>
          )}
        </Panel>
      </SettingsStage>
      <SettingsStage stage="comportement">
        <Panel id="signatures" title="Signatures" span={12}>
          <MailSignatures
            accounts={accounts.map((a) => ({ id: a.id, label: a.label, address: a.address }))}
            projects={projects}
            signatures={signatures}
          />
        </Panel>
        <Panel id="style" title="Mon style personnel" span={12}>
          <WritingStyles styles={styles.map((s) => ({ ...s, learnedAt: s.learnedAt.toISOString() }))} scopes={scopes} projects={projects} />
        </Panel>
        <Panel id="regles" title="Règles de classement" span={12} aside={<b>{rules.length}</b>}>
          <MailRules rules={rules} />
        </Panel>
        <Panel id="expediteurs" title="Expéditeurs reliés à une casquette" span={12} aside={<b>{senders.length}</b>}>
          <SenderContextList
            contexts={activeContexts}
            links={senders.map((l) => ({ sender: l.sender, contextLabel: l.contextLabel, mails: l.mails }))}
          />
        </Panel>
        <Panel id="bloques" title="Expéditeurs bloqués" span={12} aside={<b>{blocked.length}</b>}>
          <BlockedSenders blocked={blocked.map((b) => ({ ...b, since: formatDateTime(b.since) }))} />
        </Panel>
      </SettingsStage>
      {/* Sans application enregistrée, rien ne se branche : l'étage s'ouvre de lui-même. */}
      <SettingsAdvanced
        open={!ready.google && !ready.microsoft}
        summary={`Applications Google et Microsoft, mails anciens${old.count ? ` (${old.count})` : ""}`}
      >
        {apps.map((app) => (
          <Panel key={app.provider} id={`app-${app.provider}`} title={`Application ${app.label}`} span={6}>
            <OAuthAppForm
              app={{
                provider: app.provider,
                label: app.label,
                configured: app.configured,
                clientId: app.clientId,
                secretHint: app.secretHint,
                secretExpiresOn: app.secretExpiresOn,
              }}
            />
            <p className="tiny muted" style={{ marginTop: 8 }}>
              Adresse de retour à déclarer : <code className="mono">{redirectUri}</code>
            </p>
          </Panel>
        ))}
        <Panel id="anciens" title="Mails anciens" span={12} aside={old.count ? <b>{old.count}</b> : undefined}>
          <OldMails
            days={old.days}
            count={old.count}
            oldest={old.oldest ? formatDateTime(old.oldest) : null}
            lastCleanup={
              old.lastCleanup && { at: formatDateTime(old.lastCleanup.at), mails: old.lastCleanup.mails, days: old.lastCleanup.days }
            }
          />
        </Panel>
      </SettingsAdvanced>
      <LinkButton href="/reglages/messages" id="slack">
        Slack est dans les réglages des messages
      </LinkButton>
    </div>
  );
}
