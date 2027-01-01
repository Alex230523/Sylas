import { formatAgo, formatDateTime } from "@/components/format";
import { Empty } from "@/components/hud";
import { PushDeviceRemove } from "@/components/settings/push-device-remove";
import { PushSettings } from "@/components/settings/push-settings";
import { vapidConfig } from "@/lib/env";
import { listPushDevices } from "@/lib/notifications/push";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Notifications" };

/**
 * Abonnement de l'appareil aux notifications push et liste des appareils
 * abonnés, chacun avec un bouton « Retirer » (téléphone perdu).
 */
export default async function NotificationsSettingsPage() {
  await requireOwnerPage();
  const devices = await listPushDevices(getPool());
  const vapid = vapidConfig();
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Notifications</h1>
        <p className="page-intro">
          Les alertes « à surveiller » et « critiques » (santé du système, connecteur en panne, sauvegarde ratée) sont poussées sur les
          appareils abonnés. Le message ne contient qu&apos;un titre court : jamais de donnée sensible sur l&apos;écran verrouillé.
        </p>
      </div>
      <SettingsStage stage="branchements">
        <section className="panel s6" aria-labelledby="t-device">
          <h2 id="t-device" className="lbl">
            <span>Cet appareil</span>
          </h2>
          <PushSettings vapidPublicKey={vapid?.publicKey ?? null} />
        </section>
        <section className="panel s6" aria-labelledby="t-devices">
          <h2 id="t-devices" className="lbl">
            <span>Appareils abonnés</span>
            <b>{devices.length}</b>
          </h2>
          {devices.length === 0 ? (
            <Empty>Aucun appareil abonné.</Empty>
          ) : (
            <ul className="list">
              {devices.map((d) => (
                <li key={d.id} className="row">
                  <span className="stack" style={{ gap: 2 }}>
                    <span>{d.device_label ?? "Appareil"}</span>
                    <span className="mono tiny muted">
                      depuis {formatDateTime(d.created_at)} · dernier envoi {formatAgo(d.last_success_at)}
                      {d.failure_count > 0 && <span className="warn"> · {d.failure_count} échec(s)</span>}
                    </span>
                  </span>
                  <PushDeviceRemove id={d.id} label={d.device_label ?? "Appareil"} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </SettingsStage>
    </div>
  );
}
