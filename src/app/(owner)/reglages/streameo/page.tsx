import Link from "@/components/link";
import { Panel } from "@/components/hud";
import { StreameoSettings } from "@/components/home/settings";
import { getMediaSettings, listProfiles } from "@/domains/streameo/watch";
import { publicUrl } from "@/lib/env";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Réglages · Streameo" };

/**
 * Réglages › Streameo (lot 9) : l'adresse de Streameo (liens « Reprendre »)
 * et ce que Streameo doit envoyer (contrat Streameo v1).
 */
export default async function StreameoSettingsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [settings, profiles] = await Promise.all([getMediaSettings(pool), listProfiles(pool)]);
  const endpoint = new URL("/api/capture/streameo", publicUrl()).href;
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/reglages">Réglages</Link> / streameo
        </p>
        <h1 className="page-title">Streameo</h1>
        <p className="page-intro">Streameo envoie ses lectures à SYLAS ; SYLAS en tire la reprise, l&apos;historique et les trophées.</p>
      </div>
      <div className="g">
        <Panel id="adresse" title="Adresse" span={6}>
          <StreameoSettings baseUrl={settings.baseUrl} />
        </Panel>
        <Panel id="contrat" title="Contrat Streameo v1" aside={<b>{profiles.length} profils</b>} span={6}>
          <ul className="list" style={{ gap: 6 }}>
            <li>
              <p>
                Créer un jeton de portée « Streameo » dans <Link href="/reglages/raccourcis">Raccourcis et jetons</Link> et le donner à
                Streameo.
              </p>
            </li>
            <li>
              <p>
                Streameo envoie ses événements (lancé, en cours, pause, arrêté, fini) à <code className="mono">{endpoint}</code>, méthode
                POST, en-tête <code className="mono">Authorization: Bearer …</code>.
              </p>
            </li>
            <li>
              <p>
                Le format exact est dans le dépôt : <code className="mono">packages/contrat-sylas/STREAMEO.md</code>.
              </p>
            </li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
