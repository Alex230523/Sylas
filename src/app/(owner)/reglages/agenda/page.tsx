import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { formatAgo, formatDateTime } from "@/components/format";
import { Empty, Panel, StatusDot } from "@/components/hud";
import {
  CalendarsTable,
  GoogleCalendarConnect,
  ICloudConnectForm,
  OutboxRetry,
  PcmConnectForm,
} from "@/components/settings/calendar-settings";
import { listContexts } from "@/lib/contexts/contexts";
import { listCalendars } from "@/domains/calendar/calendars";
import { listOutboxAttention } from "@/domains/calendar/outbox";
import { ICLOUD_CONNECTOR_ID, PCM_CONNECTOR_ID } from "@/connectors/calendar-accounts";
import { listOAuthApps } from "@/connectors/oauth";
import { listConnectors } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";
import { DialogButton } from "@/components/add-menu";

export const metadata = { title: "Agenda — réglages" };

const OPERATION = { create: "Création", update: "Modification", delete: "Suppression" } as const;
const STATUS = { pending: "En attente", done: "Envoyé", conflict: "Conflit", failed: "En échec" } as const;

/** Brancher les agendas, régler chaque calendrier, suivre les envois vers Apple Calendar. */
export default async function AgendaSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ branche?: string; erreur?: string; reconfirmer?: string }>;
}) {
  await requireOwnerPage();
  const { branche, erreur, reconfirmer } = await searchParams;
  const pool = getPool();
  const [connectors, calendars, contexts, outbox, apps] = await Promise.all([
    listConnectors(pool),
    listCalendars(pool),
    listContexts(pool),
    listOutboxAttention(pool),
    listOAuthApps(pool),
  ]);
  const google = connectors.filter((c) => c.kind === "google-caldav");
  const googleReady = apps.some((a) => a.provider === "google" && a.configured);
  const icloud = connectors.find((c) => c.id === ICLOUD_CONNECTOR_ID);
  const pcm = connectors.find((c) => c.id === PCM_CONNECTOR_ID);
  const contextOptions = contexts.map((c) => ({ id: c.id, label: c.label }));
  const state = (c: typeof icloud) =>
    !c ? null : c.status === "ok" ? "ok" : c.status === "needs_auth" || c.status === "error" ? "critical" : ("unknown" as const);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Agenda</h1>
        <p className="page-intro">
          SYLAS enrichit Apple Calendar sans le remplacer : ce que tu crées, modifies ou supprimes ici part vers iCloud, et ce que tu fais
          sur l&apos;iPhone revient ici (toutes les 10 minutes, ou « Synchroniser maintenant » dans Connecteurs). En cas de conflit, la
          version d&apos;Apple Calendar est gardée et tu es prévenu.
        </p>
      </div>
      {branche && (
        <p role="status" className="alert">
          Agenda Google branché : la première synchronisation commence dans la minute.
        </p>
      )}
      {erreur && (
        <p role="alert" className="alert" data-tone="critical">
          Branchement interrompu : {erreur}.
        </p>
      )}
      {erreur && reconfirmer && <ReconfirmIdentity label="Reconfirmer mon identité" />}
      <SettingsStage stage="etat">
        <Panel id="envois" title="Envois vers les agendas" span={12} aside={outbox.length}>
          {outbox.length === 0 ? (
            <Empty>Rien en attente, aucun conflit ni échec ces 30 derniers jours.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr">Envois en attente, en échec ou en conflit</caption>
                <thead>
                  <tr>
                    <th scope="col">Événement</th>
                    <th scope="col">Opération</th>
                    <th scope="col">État</th>
                    <th scope="col">Détail</th>
                    <th scope="col">
                      <span className="sr">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {outbox.map((o) => (
                    <tr key={o.id}>
                      <td>{o.title}</td>
                      <td>{OPERATION[o.operation]}</td>
                      <td>{STATUS[o.status]}</td>
                      <td className="tiny mono muted">
                        {o.lastError ?? formatDateTime(o.createdAt)}
                        {o.attempts > 0 && ` · ${o.attempts} essai(s)`}
                      </td>
                      <td>{o.status === "failed" && <OutboxRetry id={o.id} title={o.title} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel
          id="icloud"
          title="Apple Calendar (iCloud)"
          span={6}
          aside={
            icloud ? <StatusDot status={state(icloud)!} label={icloud.status === "needs_auth" ? "À réautoriser" : undefined} /> : undefined
          }
        >
          {icloud && (
            <p className="tiny mono muted" style={{ marginBottom: 12 }}>
              Dernière synchronisation réussie {formatAgo(icloud.last_success_at)}
              {icloud.last_error && ` · ${icloud.last_error}`}
            </p>
          )}
          {/* Règle 8 des Réglages : le bloc dit l'état ; les identifiants se saisissent dans une fenêtre. */}
          <div className="cluster">
            <DialogButton
              label={icloud ? "Remplacer les identifiants" : "Connecter Apple Calendar"}
              className={icloud ? "btn small" : "btn primary"}
              title="Apple Calendar (iCloud)"
              wide
            >
              <ICloudConnectForm connected={Boolean(icloud)} />
            </DialogButton>
            {!icloud && <span className="tiny soft">Avec un mot de passe d&apos;application, pas ton mot de passe Apple.</span>}
          </div>
        </Panel>
        <Panel
          id="google"
          title="Google Agenda"
          span={6}
          aside={google.length ? <StatusDot status={google.some((c) => state(c) === "critical") ? "critical" : "ok"} /> : undefined}
        >
          {google.map((c) => (
            <p key={c.id} className="tiny mono muted" style={{ marginBottom: 12 }}>
              {c.label} · synchronisé {formatAgo(c.last_success_at)}
              {c.last_error && ` · ${c.last_error}`}
            </p>
          ))}
          <GoogleCalendarConnect
            ready={googleReady}
            contexts={contextOptions}
            accounts={google.map((c) => ({ id: c.id, label: c.label, needsAuth: c.status === "needs_auth" }))}
          />
        </Panel>
        <Panel id="pcm" title="Parasport Manager" span={6} aside={pcm ? <StatusDot status={state(pcm)!} /> : undefined}>
          {pcm && (
            <p className="tiny mono muted" style={{ marginBottom: 12 }}>
              Abonnement actif · lu {formatAgo(pcm.last_success_at)}
              {pcm.last_error && ` · ${pcm.last_error}`}
            </p>
          )}
          <div className="cluster">
            <DialogButton label={pcm ? "Remplacer le lien" : "S'abonner"} title="Parasport Manager" wide>
              <PcmConnectForm connected={Boolean(pcm)} contexts={contextOptions} />
            </DialogButton>
            {!pcm && <span className="tiny soft">Les matchs et entraînements du club, par le lien d&apos;abonnement.</span>}
          </div>
        </Panel>
        <Panel id="calendriers" title="Calendriers" span={12} aside={calendars.length}>
          {calendars.length === 0 ? (
            <Empty>Aucun calendrier : connecte Apple Calendar ou Google Agenda ci-dessus.</Empty>
          ) : (
            <CalendarsTable
              contexts={contextOptions}
              calendars={calendars.map((c) => ({
                id: c.id,
                displayName: c.displayName,
                connectorLabel: c.connectorLabel,
                contextId: c.contextId,
                syncEnabled: c.syncEnabled,
                writable: c.writable,
                isDefault: c.isDefault,
                eventCount: c.eventCount,
                color: c.remoteColor,
              }))}
            />
          )}
        </Panel>
      </SettingsStage>
    </div>
  );
}
