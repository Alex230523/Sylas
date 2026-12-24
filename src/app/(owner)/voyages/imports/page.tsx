import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { ImportHistory, PinTravelerImport } from "@/components/travel/pin-traveler-import";
import { listImportBatches } from "@/domains/travel/pin-traveler-import";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sources et imports" };

/**
 * Sources et imports des Voyages (atlas, 24/12/2026) : Pin Traveler d'abord —
 * importer un export, relire l'aperçu, confirmer, annuler un lot. Les autres
 * sources (photos d'Immich, trajets Uber et Bolt) gardent leurs réglages ;
 * cette page dit seulement où elles sont.
 */
export default async function TravelImportsPage() {
  await requireOwnerPage();
  const batches = await listImportBatches(getPool());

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
              <b>Dossier surveillé</b> <span className="tiny soft">· pas encore branché</span>
              <p className="tiny soft" style={{ margin: 0 }}>
                L&apos;agent du Mac surveillera iCloud Drive/SYLAS/Imports/PinTraveler/. L&apos;export depuis Pin Traveler restera un geste
                manuel.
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
        <Panel id="historique" title="Historique des lots" aside={<b>{batches.length}</b>} span={12}>
          {batches.length === 0 ? <Empty>Aucun import pour l&apos;instant.</Empty> : <ImportHistory batches={batches} />}
        </Panel>
      </div>
    </div>
  );
}
