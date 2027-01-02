import Link from "@/components/link";
import { formatAgo, formatDay } from "@/components/format";
import { Empty, Panel, StatusDot } from "@/components/hud";
import { DialogButton } from "@/components/add-menu";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import {
  ActualConnectForm,
  ActualPasswordForm,
  BudgetContextForm,
  ConsentForm,
  FinanceSettingsForm,
} from "@/components/finances/finance-settings";
import { isRecentAuth } from "@/lib/auth/owner";
import { listContexts } from "@/lib/contexts/contexts";
import { publicUrl } from "@/lib/env";
import { bankSyncSourceLabel, bankSyncStatusLabel } from "@/domains/finances/format";
import { listAccounts, listBudgets } from "@/domains/finances/overview";
import { getFinanceSettings } from "@/domains/finances/settings";
import { ACTUAL_API_VERSION } from "@/connectors/finance-accounts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Finances — réglages" };

/**
 * Réglages du module Finances (ADR 0026, 0027) : brancher Actual Budget (sur
 * le NAS, profil Docker « finances »), l'entité de chaque budget, les dates
 * des accès bancaires (Enable Banking se règle dans Actual), le classement
 * par Claude et la fréquence de la synchro bancaire.
 */
export default async function FinanceSettingsPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const [budgets, accounts, contexts, settings] = await Promise.all([
    listBudgets(pool),
    listAccounts(pool),
    listContexts(pool),
    getFinanceSettings(pool),
  ]);
  const recent = isRecentAuth(session.sessionCreatedAt);
  const options = contexts.filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }));
  const linked = accounts.filter((a) => a.bankSyncSource && !a.closed);
  // Même domaine que SYLAS, port 8020 (Caddy) ; `URL` remplace un port déjà présent au lieu d'en ajouter un second.
  const actualUrl = new URL(publicUrl().origin);
  actualUrl.port = "8020";
  const suggested = actualUrl.origin;

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Finances</h1>
        <p className="page-intro">
          Actual Budget tourne sur le NAS ; ses budgets (Perso, Tigerstorm, Prêt) et ses banques (Enable Banking) se créent dans Actual.
          SYLAS les lit, propose les catégories et écrit celles que tu choisis. Pas à pas : docs/runbooks/installer-actual-budget.md.
        </p>
      </div>
      <SettingsStage stage="branchements">
        <Panel id="actual" title="Actual Budget" span={6} aside={<span className="tiny mono">API {ACTUAL_API_VERSION}</span>}>
          {budgets.length > 0 && (
            <ul className="list" style={{ gap: 6, marginBottom: 12 }}>
              {budgets.map((b) => (
                <li key={b.connectorId} className="row">
                  <span>
                    {b.name}
                    <span className="tiny muted">
                      {" "}
                      · lu {formatAgo(b.lastSyncAt?.toISOString() ?? null)}
                      {b.serverVersion ? ` · Actual ${b.serverVersion}` : ""}
                    </span>
                  </span>
                  <StatusDot
                    status={b.status === "ok" ? "ok" : b.status === "never" ? "unknown" : "critical"}
                    label={b.status === "needs_auth" ? "Mot de passe refusé" : b.status === "error" ? "En panne" : undefined}
                  />
                </li>
              ))}
            </ul>
          )}
          {/* Règle 8 des Réglages (02/01/2027) : le bloc montre les budgets ; le branchement s'ouvre dans une fenêtre.
              Elle reste ouverte entre ses deux temps (essayer, puis choisir les budgets). */}
          {recent ? (
            <div className="cluster">
              <DialogButton
                label={budgets.length ? "Brancher un autre budget" : "Brancher Actual"}
                className={budgets.length ? "btn small" : "btn primary"}
                title="Brancher Actual Budget"
                wide
                keepOpen
              >
                <ActualConnectForm suggestedPublicUrl={suggested} contexts={options} />
              </DialogButton>
            </div>
          ) : (
            <div className="stack">
              <p className="tiny soft">Brancher Actual (un mot de passe) demande une confirmation de moins de 30 minutes.</p>
              <ReconfirmIdentity />
            </div>
          )}
        </Panel>
        <Panel id="mot-de-passe" title="Mot de passe d'Actual" span={6}>
          {budgets.length === 0 ? (
            <Empty>Aucun budget suivi pour l&apos;instant.</Empty>
          ) : recent ? (
            <div className="stack">
              <p className="tiny soft">Changé dans Actual ? SYLAS l&apos;essaie, puis le recopie dans chaque budget suivi.</p>
              <div className="cluster">
                <DialogButton label="Changer le mot de passe" title="Mot de passe d'Actual">
                  <ActualPasswordForm />
                </DialogButton>
              </div>
            </div>
          ) : (
            <div className="stack">
              <p className="tiny soft">Changer le mot de passe demande une confirmation de moins de 30 minutes.</p>
              <ReconfirmIdentity />
            </div>
          )}
        </Panel>
        <Panel id="budgets" title="Budgets suivis" span={6} aside={<b>{budgets.length}</b>}>
          {budgets.length === 0 ? (
            <Empty>Aucun.</Empty>
          ) : (
            <ul className="list" style={{ gap: 12 }}>
              {budgets.map((b) => (
                <li key={b.connectorId} className="stack" style={{ gap: 4 }}>
                  <b>{b.name}</b>
                  <BudgetContextForm connectorId={b.connectorId} contexts={options} value={b.contextId} />
                </li>
              ))}
            </ul>
          )}
          <p className="tiny soft" style={{ marginTop: 12 }}>
            Couper un budget, le synchroniser tout de suite : <Link href="/connecteurs">centre des connecteurs</Link>.
          </p>
        </Panel>
        <Panel id="comptes" title="Accès bancaires" span={6} aside={<b>{linked.length}</b>}>
          {linked.length === 0 ? (
            <Empty>
              Aucun compte relié à une banque dans Actual. Dans Actual : Réglages › Synchro bancaire › Enable Banking, puis « Relier » sur
              chaque compte.
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 14 }}>
              {linked.map((a) => (
                <li key={`${a.connectorId}-${a.remoteId}`} className="stack" style={{ gap: 4 }}>
                  <div className="row">
                    <span>
                      {a.name}
                      <span className="tiny muted">
                        {" "}
                        · {a.budgetName} · {bankSyncSourceLabel(a.bankSyncSource)}
                      </span>
                    </span>
                    <span className="tiny mono">{bankSyncStatusLabel(a.bankSyncStatus)}</span>
                  </div>
                  <span className="tiny muted">
                    {a.expiresOn ? `Accès valable jusqu'au ${formatDay(a.expiresOn)}` : "Date de l'accès pas encore notée"}
                    {a.lastBankSyncAt ? ` · dernière synchro ${formatAgo(a.lastBankSyncAt.toISOString())}` : ""}
                  </span>
                  <div className="cluster">
                    <DialogButton
                      label="Noter l'accès"
                      hidden={` : ${a.name}`}
                      title={`Accès bancaire : ${a.name}`}
                      subtitle={a.budgetName}
                    >
                      <ConsentForm
                        connectorId={a.connectorId}
                        remoteId={a.remoteId}
                        account={a.name}
                        givenOn={a.consentGivenOn}
                        days={a.consentDays}
                      />
                    </DialogButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="tiny soft" style={{ marginTop: 12 }}>
            Une banque donne son accès pour 90 jours au plus : SYLAS crée une tâche 14 jours avant la fin.
          </p>
        </Panel>
      </SettingsStage>
      <SettingsStage stage="comportement">
        <Panel id="classement" title="Classement par Claude" span={12}>
          <p className="tiny soft" style={{ marginBottom: 12 }}>
            Les transactions qu&apos;Actual n&apos;a pas classées passent par Claude (Haiku) : seulement le bénéficiaire, le libellé, la
            note, le montant et la date, jamais un numéro de compte. Ce qu&apos;il pose seul reste annulable dans la revue du mois.
          </p>
          <FinanceSettingsForm settings={settings} />
        </Panel>
      </SettingsStage>
    </div>
  );
}
