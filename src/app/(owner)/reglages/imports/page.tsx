import { Panel } from "@/components/hud";
import { ExportUpload } from "@/components/settings/export-import";
import { AmazonIgnoreAll, AmazonLineActions } from "@/components/settings/amazon-sorting";
import { formatDayYear } from "@/components/format";
import { formatCents } from "@/domains/finances/format";
import { pendingAmazonLines } from "@/domains/inventory/amazon";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Exports de tes services" };

/**
 * Réglages › Exports (lot 20) : la loi européenne (RGPD) oblige chaque
 * service à donner à Alex une copie de ses données. Il la demande au service,
 * reçoit un fichier quelques jours plus tard, et le dépose ici : SYLAS en
 * tire ce qui complète son historique, sans garder le fichier.
 */
export default async function ExportsSettingsPage() {
  await requireOwnerPage();
  const amazon = await pendingAmazonLines(getPool());
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Exports de tes services</h1>
        <p className="page-intro">
          Chaque service doit te donner une copie de tes données (RGPD). Demande-la, puis dépose ici le fichier reçu : SYLAS en tire ce qui
          complète ton historique, et ne garde pas le fichier. À refaire une ou deux fois par an ; rien n&apos;est compté deux fois.
        </p>
      </div>
      <SettingsStage stage="branchements">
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
        <Panel id="amazon" title="Amazon" span={6}>
          <div className="stack">
            <ol className="steps">
              <li>amazon.fr › Compte › « Demander vos données » › « Vos commandes » (quelques jours).</li>
              <li>Ouvrir le zip reçu : le fichier est Your Orders › Retail.OrderHistory.1.csv.</li>
              <li>Le déposer ici, puis trier les articles ci-dessous.</li>
            </ol>
            <p className="tiny soft">
              Rien n&apos;entre seul dans l&apos;inventaire : tu choisis article par article. Un objet ajouté garde sa date d&apos;achat,
              son prix et la fin de la garantie légale (deux ans). Les montants ne deviennent pas des dépenses : elles arrivent déjà par ta
              banque.
            </p>
            <ExportUpload
              endpoint="/api/imports/amazon"
              label="Fichier Retail.OrderHistory.1.csv"
              accept=".csv,text/csv"
              button="Importer les commandes"
            />
          </div>
        </Panel>
        <Panel id="trajets" title="Uber et Bolt" span={6}>
          <div className="stack">
            <ol className="steps">
              <li>Uber : myprivacy.uber.com › « Télécharger vos données » ; le fichier est Rider › trips_data.csv.</li>
              <li>Bolt : appli › Profil › Confidentialité › « Télécharger mes données » ; prendre le fichier des courses (CSV ou JSON).</li>
              <li>Le déposer ici (un service à la fois).</li>
            </ol>
            <p className="tiny soft">
              Seules les villes sont gardées : elles rejoignent la carte des Voyages, avec les jours où tu y étais. Une ville déjà sur la
              carte (photos, saisie) n&apos;est pas doublée. Ni montants, ni adresses, ni horaires ne sont gardés.
            </p>
            <ExportUpload
              endpoint="/api/imports/trajets"
              label="Fichier des courses"
              accept=".csv,.json,text/csv,application/json"
              button="Importer les villes"
            />
          </div>
        </Panel>
      </SettingsStage>
      {amazon.total > 0 && (
        <SettingsStage stage="comportement">
          <Panel id="amazon-a-trier" title={`Commandes Amazon à trier (${amazon.total})`} span={12}>
            <div className="stack">
              <ul className="facts-list" aria-label="Articles Amazon à trier">
                {amazon.lines.map((l) => (
                  <li key={l.id}>
                    <span className="fact-text">
                      {l.productName}
                      <span className="tiny soft">
                        {" "}
                        · {formatDayYear(l.orderedOn)}
                        {l.quantity > 1 ? ` · ×${l.quantity}` : ""}
                        {l.unitPriceCents !== null && (l.currency ?? "EUR") === "EUR" ? ` · ${formatCents(l.unitPriceCents)}` : ""}
                      </span>
                    </span>
                    <AmazonLineActions id={l.id} name={l.productName} />
                  </li>
                ))}
              </ul>
              {amazon.total > amazon.lines.length && (
                <p className="tiny soft">
                  Les {amazon.lines.length} plus récents sur {amazon.total} ; les suivants apparaissent après le tri.
                </p>
              )}
              <div>
                <AmazonIgnoreAll total={amazon.total} />
              </div>
            </div>
          </Panel>
        </SettingsStage>
      )}
    </div>
  );
}
