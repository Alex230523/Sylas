import Link from "@/components/link";
import { Panel } from "@/components/hud";
import { CaptureTokens } from "@/components/settings/capture-tokens";
import { publicUrl } from "@/lib/env";
import { listCaptureTokens } from "@/domains/tasks/capture";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsAdvanced, SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Raccourcis iOS" };

/**
 * Raccourcis iOS : « Dis Siri, note dans SYLAS… » (capture, lot 1),
 * « Dis Siri, SYLAS » (assistant, lot 2) et « Range ce ticket » (documents,
 * lot 3), « Pour le Homestead » et « Dis Siri, Homestead » (trouvailles,
 * lot 11) ; jetons à portée et mode d'emploi.
 */
export default async function ShortcutsPage() {
  await requireOwnerPage();
  const tokens = await listCaptureTokens(getPool());
  const endpoint = new URL("/api/capture", publicUrl()).href;
  const siriEndpoint = new URL("/api/assistant/siri", publicUrl()).href;
  const documentsEndpoint = new URL("/api/capture/document", publicUrl()).href;
  const healthEndpoint = new URL("/api/capture/sante", publicUrl()).href;
  const arrivalEndpoint = new URL("/api/capture/sport", publicUrl()).href;
  const memoEndpoint = new URL("/api/capture/note", publicUrl()).href;
  const streameoEndpoint = new URL("/api/capture/streameo", publicUrl()).href;
  const homesteadEndpoint = new URL("/api/capture/homestead", publicUrl()).href;
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Raccourcis iOS</h1>
        <p className="page-intro">
          Trois Raccourcis : « Note dans SYLAS » range une phrase en tâche « à trier » ; « SYLAS » pose une question à l&apos;assistant, qui
          répond à voix haute et ne fait que des propositions à valider ; « Range ce ticket » envoie une photo ou un PDF dans Documents.
          Deux portées de plus pour le sport (mode d&apos;emploi dans <Link href="/reglages/sport">Réglages › Sport</Link>) : « Apple Santé
          » pour Health Auto Export, « Sport » pour l&apos;arrivée à la salle. Chaque jeton n&apos;ouvre que sa porte ; SYLAS reste
          joignable uniquement par Tailscale.
        </p>
      </div>
      <SettingsStage stage="branchements">
        <Panel id="jetons" title="Jetons de capture" span={6}>
          <CaptureTokens
            endpoint={endpoint}
            siriEndpoint={siriEndpoint}
            documentsEndpoint={documentsEndpoint}
            healthEndpoint={healthEndpoint}
            arrivalEndpoint={arrivalEndpoint}
            memoEndpoint={memoEndpoint}
            streameoEndpoint={streameoEndpoint}
            homesteadEndpoint={homesteadEndpoint}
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
      </SettingsStage>
      <SettingsAdvanced summary="Le mode d'emploi de chaque raccourci : Siri, Homestead, Pin Traveler, « Range ce ticket ».">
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
        <Panel id="homestead" title="« Pour le Homestead » et « Dis Siri, Homestead »" span={12}>
          <ol className="steps">
            <li>Créer un jeton de portée « Homestead » (plus haut).</li>
            <li>
              Raccourcis → « + » → nommer le Raccourci « Pour le Homestead » ; l&apos;afficher dans la feuille de partage (liens, texte). Il
              apparaît dans Safari, Instagram, TikTok, Amazon…
            </li>
            <li>
              Action « Obtenir le contenu de l&apos;URL » : URL <code className="mono">{homesteadEndpoint}</code>, méthode POST, en-tête{" "}
              <code className="mono">Authorization</code> = <code className="mono">Bearer</code> + le jeton, corps JSON avec le champ{" "}
              <code className="mono">texte</code> = l&apos;entrée partagée.
            </li>
            <li>
              « Obtenir la valeur du dictionnaire » pour la clé <code className="mono">message</code>, puis « Afficher la notification ».
            </li>
            <li>
              Pour la voix : dupliquer le Raccourci, le nommer « Homestead », remplacer l&apos;entrée par « Dicter le texte » et ajouter le
              champ <code className="mono">source</code> = <code className="mono">dictee</code>.
            </li>
          </ol>
          <p className="tiny muted" style={{ marginTop: 12 }}>
            La trouvaille arrive dans Homestead › Trouvailles › À trier ; SYLAS lit le titre et l&apos;image du lien, Claude propose où la
            ranger, tu valides. Ce jeton ne permet jamais de lire tes trouvailles. Pas à pas : docs/runbooks/raccourci-homestead.md.
          </p>
        </Panel>
        <Panel id="voyages" title="Dossier Pin Traveler du Mac" span={12}>
          <p style={{ margin: 0 }}>
            Un jeton de portée « Voyages » sert au service du Mac qui dépose tes exports Pin Traveler (iCloud
            Drive/SYLAS/Imports/PinTraveler/). Il ne permet que ce dépôt : il ne lit rien et n&apos;importe rien. Tu valides chaque dépôt
            dans <Link href="/voyages/imports#dossier-surveille">Voyages › Sources et imports</Link>. Installation :
            docs/runbooks/importer-pin-traveler.md.
          </p>
        </Panel>
        <Panel id="range-ce-ticket" title="« Range ce ticket »" span={12}>
          <ol className="steps">
            <li>Créer un jeton de portée « Documents » (plus haut).</li>
            <li>
              Raccourcis → « + » → nommer le Raccourci « Range ce ticket » ; l&apos;afficher dans la feuille de partage (photos, PDF).
            </li>
            <li>Action « Prendre une photo » (ou l&apos;entrée partagée).</li>
            <li>
              Action « Obtenir le contenu de l&apos;URL » : URL <code className="mono">{documentsEndpoint}</code>, méthode POST, en-tête{" "}
              <code className="mono">Authorization</code> = <code className="mono">Bearer</code> + le jeton, corps « Formulaire » avec le
              champ <code className="mono">fichier</code> (la photo) et, si tu veux, <code className="mono">titre</code> et{" "}
              <code className="mono">categorie</code> (facture, garantie, contrat, administratif, autre).
            </li>
            <li>
              « Obtenir la valeur du dictionnaire » pour la clé <code className="mono">message</code>, puis « Afficher la notification ».
            </li>
          </ol>
          <p className="tiny muted" style={{ marginTop: 12 }}>
            Le document part dans Paperless (OCR, classement) s&apos;il est branché, sinon dans le coffre. Ce jeton ne permet jamais de lire
            un document, ni de ranger un papier d&apos;identité ou un document de santé. Pas à pas : docs/runbooks/installer-paperless.md.
          </p>
        </Panel>
      </SettingsAdvanced>
    </div>
  );
}
