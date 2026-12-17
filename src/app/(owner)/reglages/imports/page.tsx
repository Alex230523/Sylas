import { Panel } from "@/components/hud";
import { ExportUpload } from "@/components/settings/export-import";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Exports de tes services" };

/**
 * Réglages › Exports (lot 20) : la loi européenne (RGPD) oblige chaque
 * service à donner à Alex une copie de ses données. Il la demande au service,
 * reçoit un fichier quelques jours plus tard, et le dépose ici : SYLAS en
 * tire ce qui complète son historique, sans garder le fichier.
 */
export default async function ExportsSettingsPage() {
  await requireOwnerPage();
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Exports de tes services</h1>
        <p className="page-intro">
          Chaque service doit te donner une copie de tes données (RGPD). Demande-la, puis dépose ici le fichier reçu : SYLAS en tire ce qui
          complète ton historique, et ne garde pas le fichier. À refaire une ou deux fois par an ; rien n&apos;est compté deux fois.
        </p>
      </div>
      <div className="g">
        <Panel id="netflix" title="Netflix" span={6}>
          <div className="stack">
            <ol className="steps">
              <li>netflix.com › Compte › Sécurité et confidentialité › « Télécharger vos informations personnelles » (quelques jours).</li>
              <li>Ouvrir le zip reçu : le fichier est CONTENT_INTERACTION › ViewingActivity.csv.</li>
              <li>Le déposer ici.</li>
            </ol>
            <p className="tiny soft">
              Films vus (45 minutes ou plus) et épisodes (15 minutes ou plus) rejoignent l&apos;historique de Streameo, profil « Netflix · …
              », donc le Hall of Fame et le récap de l&apos;année. Bandes-annonces et aperçus sont ignorés.
            </p>
            <ExportUpload
              endpoint="/api/imports/netflix"
              label="Fichier ViewingActivity.csv"
              accept=".csv,text/csv"
              button="Importer l'historique"
            />
          </div>
        </Panel>
      </div>
    </div>
  );
}
