import { AppleExportImport } from "@/components/health/apple-export-import";
import Link from "@/components/link";
import { formatTime } from "@/components/format";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { ImportForm } from "@/components/health/import-form";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Importer des mesures" };

/**
 * Importer un fichier de mesures (lot B) : un CSV exporté par l'application
 * d'un appareil, colonne par colonne. Zone santé : connexion de moins de 30
 * minutes. Le fichier n'est gardé nulle part.
 */
export default async function ImportPage() {
  const session = await requireOwnerPage();
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return (
      <div className="stack">
        <div>
          <h1 className="page-title">Importer des mesures</h1>
          <p className="page-intro">Zone protégée : l&apos;import demande une confirmation de moins de 30 minutes.</p>
        </div>
        <section className="panel" aria-labelledby="zone-protegee">
          <h2 id="zone-protegee" className="lbl">
            <span>Reconfirmer ton identité</span>
          </h2>
          <ReconfirmIdentity />
        </section>
      </div>
    );
  }
  await audit(getPool(), { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "import" } });
  const closesAt = new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000);
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Importer des mesures</h1>
          <p className="page-intro">
            Zone ouverte jusqu&apos;à <span className="mono">{formatTime(closesAt)}</span>. Un fichier CSV exporté par l&apos;application
            d&apos;un appareil : tu dis ce que contient chaque colonne, SYLAS vérifie, puis tu importes.
          </p>
        </div>
        <div className="cluster">
          <Link className="lnk" href="/sante/mesures">
            ← Mesures
          </Link>
          <Link className="lnk" href="/sante/appareils">
            Appareils →
          </Link>
        </div>
      </div>

      <section className="panel stack" aria-labelledby="t-apple">
        <h2 id="t-apple" className="lbl">
          <span>Tout l&apos;historique de l&apos;app Santé d&apos;Apple</span>
        </h2>
        <p className="tiny soft">
          Sur l&apos;iPhone : app Santé, ta photo en haut à droite, « Exporter toutes les données de santé ». Envoie l&apos;archive sur ce
          Mac, puis choisis-la ici. Elle ne quitte pas cet appareil : le navigateur l&apos;ouvre et n&apos;envoie à SYLAS que les pas,
          l&apos;énergie active, les mesures du corps, le cœur et les séances de sport avec leur tracé.
        </p>
        <AppleExportImport />
        <ul className="list tiny soft" style={{ gap: 4 }}>
          <li>Rejouable : importer deux fois ne double rien.</li>
          <li>
            Un jour qui a déjà sa valeur (reçue par l&apos;envoi de chaque jour) la garde : l&apos;historique ne remplit que les trous.
          </li>
          <li>Une séance déjà là (envoi quotidien, archive Strava) n&apos;est pas doublée : elle est seulement complétée.</li>
          <li>Pas et énergie : quand plusieurs sources se recouvrent un même jour, la plus complète est gardée, jamais leur somme.</li>
        </ul>
      </section>

      <section className="panel stack" aria-labelledby="t-import">
        <h2 id="t-import" className="lbl">
          <span>Fichier et colonnes</span>
        </h2>
        <ImportForm />
      </section>

      <section className="panel stack" aria-labelledby="t-regles">
        <h2 id="t-regles" className="lbl">
          <span>Ce que fait l&apos;import, et ce qu&apos;il ne fait pas</span>
        </h2>
        <ul className="list" style={{ gap: 6 }}>
          <li>Rien n&apos;est écrit avant « Importer », proposé seulement après une vérification à blanc.</li>
          <li>Une colonne n&apos;est importée que si tu dis ce qu&apos;elle mesure et dans quelle unité. Rien n&apos;est deviné.</li>
          <li>Une valeur illisible, hors bornes, ou une tension sans ses deux chiffres est écartée et comptée.</li>
          <li>
            Importer deux fois le même fichier ne double rien. Une mesure déjà reçue d&apos;Apple Santé à la même minute n&apos;est pas
            reprise.
          </li>
          <li>Une observation que tu avais retirée ne revient pas.</li>
          <li>
            Le fichier n&apos;est gardé nulle part ; ses mesures sont chiffrées comme les autres, avec la provenance « Fichier importé ».
          </li>
          <li>Pas encore : mesures par membre (bras, jambes, tronc), fichiers Excel, formats propres à une marque.</li>
        </ul>
      </section>
    </div>
  );
}
