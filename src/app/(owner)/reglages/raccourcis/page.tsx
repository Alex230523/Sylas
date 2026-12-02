import { Panel } from "@/components/hud";
import { CaptureTokens } from "@/components/settings/capture-tokens";
import { publicUrl } from "@/lib/env";
import { listCaptureTokens } from "@/domains/tasks/capture";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Raccourcis iOS" };

/**
 * Raccourcis iOS : « Dis Siri, note dans SYLAS… » (capture, lot 1) et
 * « Dis Siri, SYLAS » (assistant, lot 2) ; jetons à portée et mode d'emploi.
 */
export default async function ShortcutsPage() {
  await requireOwnerPage();
  const tokens = await listCaptureTokens(getPool());
  const endpoint = new URL("/api/capture", publicUrl()).href;
  const siriEndpoint = new URL("/api/assistant/siri", publicUrl()).href;
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Raccourcis iOS</h1>
        <p className="page-intro">
          Deux Raccourcis : « Note dans SYLAS » range une phrase en tâche « à trier » ; « SYLAS » pose une question à l&apos;assistant, qui
          répond à voix haute et ne fait que des propositions à valider. Chaque jeton n&apos;ouvre que sa porte ; SYLAS reste joignable
          uniquement par Tailscale.
        </p>
      </div>
      <div className="g">
        <Panel id="jetons" title="Jetons de capture" span={6}>
          <CaptureTokens
            endpoint={endpoint}
            siriEndpoint={siriEndpoint}
            tokens={tokens.map((t) => ({
              id: t.id,
              label: t.label,
              scope: t.scope,
              hint: t.hint,
              createdAt: t.createdAt.toISOString(),
              lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
              revoked: Boolean(t.revokedAt),
            }))}
          />
        </Panel>
        <Panel id="mode-emploi" title="Créer le Raccourci" span={6}>
          <ol className="steps">
            <li>App Raccourcis → « + » → nommer le Raccourci « Note dans SYLAS » (c&apos;est la phrase à dire à Siri).</li>
            <li>Action « Dicter le texte » (ou « Demander une entrée » pour taper).</li>
            <li>
              Action « Obtenir le contenu de l&apos;URL » : URL <code className="mono">{endpoint}</code>, méthode POST, en-tête{" "}
              <code className="mono">Authorization</code> = <code className="mono">Bearer</code> + le jeton, corps JSON avec le champ{" "}
              <code className="mono">text</code> = le texte dicté.
            </li>
            <li>
              Action « Obtenir la valeur du dictionnaire » pour la clé <code className="mono">message</code>, puis « Énoncer le texte ».
            </li>
            <li>
              Partage depuis Safari : dans les réglages du Raccourci, activer « Afficher dans la feuille de partage » et envoyer aussi le
              champ <code className="mono">url</code>.
            </li>
          </ol>
          <p className="tiny muted" style={{ marginTop: 12 }}>
            Exemple : « Note dans SYLAS : appeler le garage demain à 9 heures » → tâche « Appeler le garage », demain 09:00, à trier. Pas à
            pas complet : docs/runbooks/raccourci-siri.md.
          </p>
        </Panel>
        <Panel id="siri-assistant" title="« Dis Siri, SYLAS »" span={12}>
          <ol className="steps">
            <li>Créer un jeton de portée « Assistant » (à gauche).</li>
            <li>Raccourcis → « + » → nommer le Raccourci « SYLAS ».</li>
            <li>Action « Dicter le texte ».</li>
            <li>
              Action « Obtenir le contenu de l&apos;URL » : URL <code className="mono">{siriEndpoint}</code>, méthode POST, en-tête{" "}
              <code className="mono">Authorization</code> = <code className="mono">Bearer</code> + le jeton, corps JSON avec le champ{" "}
              <code className="mono">text</code> = le texte dicté.
            </li>
            <li>
              « Obtenir la valeur du dictionnaire » pour la clé <code className="mono">reply</code>, puis « Énoncer le texte ».
            </li>
          </ol>
          <p className="tiny muted" style={{ marginTop: 12 }}>
            « Dis Siri, SYLAS » → « Qu&apos;est-ce que j&apos;ai demain ? ». Une question dans les dix minutes poursuit la même conversation
            (lisible dans Assistant). Une action demandée devient une proposition à valider dans SYLAS. Pas à pas :
            docs/runbooks/siri-assistant.md.
          </p>
        </Panel>
      </div>
    </div>
  );
}
