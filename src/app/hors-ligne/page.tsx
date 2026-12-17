import { OfflineApp } from "@/components/offline/offline-app";
import { OfflineKeeper } from "@/components/offline/offline-keeper";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Hors ligne" };

/**
 * /hors-ligne (lot 19, ADR 0049) : la copie de SYLAS gardée sur l'appareil.
 * Hors de la coquille d'Alex exprès : le service worker garde CETTE page en
 * cache, et elle ne doit contenir aucune donnée — tout vient de la copie
 * chiffrée du navigateur. Sans réseau, toute autre adresse ramène ici.
 */
export default async function OfflinePage() {
  await requireOwnerPage();
  return (
    <main id="main" className="content offline-page">
      <div className="stack">
        <div>
          <h1 className="page-title">Hors ligne</h1>
          <p className="page-intro">
            Ta copie de SYLAS sur cet appareil : tâches, agenda des 30 prochains jours, notes récentes. Ce que tu fais ici part dès que le
            réseau revient.
          </p>
        </div>
        <OfflineApp />
      </div>
      {/* La première visite peut se faire ici : le service worker s'enregistre et prépare la page. */}
      <OfflineKeeper />
    </main>
  );
}
