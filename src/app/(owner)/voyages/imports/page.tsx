import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { MapImageLinks } from "@/components/travel/map-image";
import { ImportHistory, PinTravelerImport } from "@/components/travel/pin-traveler-import";
import { WatchedFolder } from "@/components/travel/watched-folder";
import { listDeposits, watchStatus } from "@/domains/travel/pin-traveler-deposits";
import { listImportBatches } from "@/domains/travel/pin-traveler-import";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sources et imports" };

/**
 * Sources et imports des Voyages (atlas, 24/12/2026) : Pin Traveler d'abord —
 * importer un export, relire l'aperçu, confirmer, annuler un lot ; valider ou
 * écarter ce que le dossier surveillé du Mac a déposé. Les autres
 * sources (photos d'Immich, trajets Uber et Bolt) gardent leurs réglages ;
 * cette page dit seulement où elles sont.
 */
export default async function TravelImportsPage() {
  await requireOwnerPage();
  const db = getPool();
  const [batches, deposits, watch] = await Promise.all([listImportBatches(db), listDeposits(db), watchStatus(db)]);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Sources et imports</h1>
        <p className="page-intro">
          Ta carte se nourrit de tes exports Pin Traveler, sans Immich ni NAS. Tu continues à utiliser Pin Traveler, ou tu t&apos;en
          détaches : les lieux importés sont à toi, avec leur provenance.
        </p>
      </div>
      <div className="g">
        <Panel id="pin-traveler" title="Importer depuis Pin Traveler" span={12}>
          <PinTravelerImport />
        </Panel>
        <Panel
          id="dossier-surveille"
          title="Dossier surveillé du Mac"
          aside={watch.pending > 0 ? <b>{watch.pending} à valider</b> : undefined}
          span={12}
        >
          <WatchedFolder status={watch} deposits={deposits} />
        </Panel>
        <Panel id="modes" title="Modes de Pin Traveler" span={6}>
          <ul className="list" style={{ gap: 8 }}>
            <li>
              <b>Import manuel</b> <span className="tiny soft">· actif</span>
              <p className="tiny soft" style={{ margin: 0 }}>
                Dans Pin Traveler : « Export Your Pins &amp; Trips as CSV Files », puis dépose ici les fichiers (Mac) ou choisis-les dans
                Fichiers (iPhone).
              </p>
            </li>
            <li>
              <b>Dossier surveillé</b>{" "}
              <span className="tiny soft">
                · {watch.paused ? "suspendu" : watch.lastSuccessAt ? "actif" : "prêt, à installer sur le Mac"}
              </span>
              <p className="tiny soft" style={{ margin: 0 }}>
                L&apos;agent du Mac surveille iCloud Drive/SYLAS/Imports/PinTraveler/ et dépose ici ce que tu y mets ; tu valides dans le
                panneau ci-dessus. L&apos;export depuis Pin Traveler reste un geste manuel.
              </p>
            </li>
            <li>
              <b>Connexion directe</b> <span className="tiny soft">· indisponible</span>
              <p className="tiny soft" style={{ margin: 0 }}>
                Les tutoriels officiels (pintraveler.net/tutorials, lus le 24/12/2026) ne décrivent ni API, ni import, ni synchronisation :
                seulement l&apos;export CSV. SYLAS ne lit donc aucune interface privée et n&apos;envoie rien vers Pin Traveler.
              </p>
            </li>
          </ul>
        </Panel>
        <Panel id="autres-sources" title="Autres sources" span={6}>
          <ul className="list" style={{ gap: 8 }}>
            <li>
              <Link href="/reglages/photos">Photos d&apos;Immich</Link>
              <span className="tiny soft"> · enrichit les souvenirs quand tu le branches ; la carte marche sans.</span>
            </li>
            <li>
              <Link href="/reglages/imports#trajets">Trajets Uber et Bolt</Link>
              <span className="tiny soft"> · les villes de tes courses.</span>
            </li>
            <li>
              <Link href="/voyages/lieux">Lieux saisis à la main</Link>
              <span className="tiny soft"> · tes corrections gagnent toujours sur un import.</span>
            </li>
          </ul>
        </Panel>
        <Panel id="exporter" title="Exporter mes voyages" span={12}>
          <p style={{ margin: "0 0 8px" }}>
            Tes lieux et tes voyages, dans des formats ouverts. Le fichier est rendu à ton navigateur seulement.
          </p>
          <div className="table-wrap">
            <table className="table">
              <caption className="sr">Formats d&apos;export, en version complète ou expurgée</caption>
              <thead>
                <tr>
                  <th scope="col">Format</th>
                  <th scope="col">Pour</th>
                  <th scope="col">Complet</th>
                  <th scope="col">Expurgé</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["csv", "CSV des lieux", "un tableur"],
                    ["csv-voyages", "CSV des voyages et étapes", "un tableur"],
                    ["json", "JSON", "une sauvegarde lisible, un autre outil"],
                    ["geojson", "GeoJSON", "une carte (QGIS, geojson.io)"],
                    ["kml", "KML", "Google Earth, Apple Plans"],
                  ] as const
                ).map(([format, label, use]) => (
                  <tr key={format}>
                    <th scope="row">{label}</th>
                    <td>{use}</td>
                    <td>
                      <a href={`/api/voyages/export?format=${format}`}>
                        Télécharger<span className="sr"> {label}, complet</span>
                      </a>
                    </td>
                    <td>
                      <a href={`/api/voyages/export?format=${format}&partage=1`}>
                        Télécharger<span className="sr"> {label}, expurgé</span>
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tiny soft">
            Expurgé : lieux visités seulement, positions arrondies au centième de degré (environ un kilomètre), sans note, alias, distance
            au domicile ni provenance. Les liaisons entre étapes sont marquées « estimées ». Pas de GPX : il est réservé aux traces réelles,
            et SYLAS n&apos;en enregistre pas. Une cellule qui ressemblerait à une formule est neutralisée dans les CSV.
          </p>
        </Panel>
        <Panel id="carte-en-image" title="La carte en image" span={12}>
          <p style={{ margin: "0 0 8px" }}>
            Ta carte dans un fichier qui s&apos;ouvre partout : les pays visités colorés, un point par lieu, aucun nom de lieu ni de voyage.
            Le SVG s&apos;agrandit sans perte et s&apos;imprime ; le PNG se colle dans un message. Pour un PDF : ouvre le SVG, puis «
            Imprimer › Enregistrer en PDF ».
          </p>
          <div className="table-wrap">
            <table className="table">
              <caption className="sr">Carte en image : cadrage, en version complète ou expurgée</caption>
              <thead>
                <tr>
                  <th scope="col">Cadrage</th>
                  <th scope="col">Complète</th>
                  <th scope="col">Expurgée (lieux visités, positions arrondies)</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["monde", "Le monde entier"],
                    ["lieux", "Resserrée sur mes lieux"],
                  ] as const
                ).map(([frame, label]) => (
                  <tr key={frame}>
                    <th scope="row">{label}</th>
                    <td>
                      <MapImageLinks href={`/api/voyages/export?format=svg&cadrage=${frame}`} label={`${label}, complète`} />
                    </td>
                    <td>
                      <MapImageLinks href={`/api/voyages/export?format=svg&cadrage=${frame}&partage=1`} label={`${label}, expurgée`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tiny soft" style={{ margin: "8px 0 0" }}>
            Les couleurs sont celles que tu as réglées sur la carte. Contours des pays : Natural Earth (domaine public), à petite échelle —
            les très petits pays n&apos;ont pas de contour, et une carte très resserrée montre des côtes simplifiées. Les frontières sont
            celles de cette source, qui dessine la situation de fait : un territoire disputé peut y apparaître rattaché à un pays. La carte
            d&apos;une seule année se télécharge depuis <Link href="/voyages/bilan">Mon année</Link>.
          </p>
        </Panel>
        <Panel id="historique" title="Historique des lots" aside={<b>{batches.length}</b>} span={12}>
          {batches.length === 0 ? <Empty>Aucun import pour l&apos;instant.</Empty> : <ImportHistory batches={batches} />}
        </Panel>
      </div>
    </div>
  );
}
