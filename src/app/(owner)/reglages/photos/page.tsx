import Link from "@/components/link";
import { formatAgo } from "@/components/format";
import { Panel, StatusDot } from "@/components/hud";
import { ImmichDisconnect, ImmichForm } from "@/components/memory/photos-settings";
import { mapDirectory } from "@/lib/env";
import { baseMapStatus } from "@/domains/travel/map-files";
import { immichStatus } from "@/connectors/photos-accounts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Réglages · Photos et carte" };

/**
 * Réglages › Photos et carte (lot 6) : Immich (photos des voyages) et la
 * carte hors ligne posée sur le NAS.
 */
export default async function PhotoSettingsPage() {
  await requireOwnerPage();
  const [immich, base] = await Promise.all([immichStatus(getPool()), baseMapStatus(mapDirectory())]);
  const status = !immich.connected ? "unknown" : immich.status === "ok" ? "ok" : immich.status === "never" ? "unknown" : "critical";

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/reglages">Réglages</Link> / photos et carte
        </p>
        <h1 className="page-title">Photos et carte</h1>
        <p className="page-intro">
          SYLAS lit dans Immich les dates, les lieux et les villes des photos de tes voyages ; les images restent dans Immich. La carte du
          monde est posée sur le NAS : aucune tuile ne vient d&apos;un serveur extérieur.
        </p>
      </div>
      <div className="g">
        <Panel
          id="immich"
          title="Immich"
          aside={<StatusDot status={status} label={immich.connected ? (immich.enabled ? "Branché" : "Coupé") : "Non branché"} />}
          span={7}
        >
          <div className="stack">
            {immich.connected && (
              <p className="tiny soft">
                {immich.baseUrl}
                {immich.lastSuccessAt ? ` · dernière lecture ${formatAgo(immich.lastSuccessAt)}` : " · pas encore lu"}
                {immich.lastError ? ` · ${immich.lastError}` : ""}
              </p>
            )}
            <ImmichForm connected={immich.connected} baseUrl={immich.baseUrl} publicUrl={immich.publicUrl} />
            {immich.connected && <ImmichDisconnect />}
            <p className="tiny soft">
              Installer Immich sur le NAS (profil « photos ») et créer la clé : runbook « Installer Immich ». Permissions de la clé :
              asset.read et asset.view seulement.
            </p>
          </div>
        </Panel>
        <Panel
          id="carte"
          title="Carte hors ligne"
          aside={<StatusDot status={base.installed ? "ok" : "warning"} label={base.installed ? "Installée" : "À poser"} />}
          span={5}
        >
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>Fond de carte (monde.pmtiles)</span>
              <span className="mono tiny">
                {base.sizeBytes ? `${Math.round(base.sizeBytes / 1_048_576).toLocaleString("fr-BE")} Mo` : "absent"}
              </span>
            </li>
            <li className="row">
              <span>Polices</span>
              <span className="mono tiny">{base.fonts ? "OK" : "absentes"}</span>
            </li>
            <li className="row">
              <span>Icônes</span>
              <span className="mono tiny">{base.sprites ? "OK" : "absentes"}</span>
            </li>
          </ul>
          <p className="tiny soft" style={{ marginTop: 12 }}>
            <Link href="/reglages/carte">Installation guidée du fond de carte</Link> : ce qui manque, fichier par fichier, et les gestes à
            faire. La page <Link href="/voyages/carte">Carte</Link> s&apos;en sert dès que les fichiers sont là.
          </p>
        </Panel>
      </div>
    </div>
  );
}
