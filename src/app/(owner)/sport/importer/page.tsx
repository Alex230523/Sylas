import Link from "@/components/link";
import { formatAgo, formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { StravaArchiveImport } from "@/components/sport/import-archive";
import { ActivityFilesImport } from "@/components/sport/import-files";
import { stravaStatus } from "@/connectors/sport-accounts";
import { localDate } from "@/lib/time";
import { ACTIVITY_FILE_MAX_BYTES } from "@/domains/sport/activity-files";
import { listReceipts } from "@/domains/sport/apple-health";
import { formatDistance, SPORT_IDS, SPORTS } from "@/domains/sport/format";
import { listStravaActivities, stravaActivityUrl } from "@/domains/sport/strava";
import { isStravaRun, recentRunStarts, unkeptActivities } from "@/domains/sport/strava-kept";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Importer des courses" };

/**
 * Sport › Importer des courses (29/12/2026) : trois chemins pour qu'aucune sortie ne se perde — Apple Santé
 * (automatique), le fichier d'une sortie, l'archive Strava complète — et la liste des courses vues chez Strava
 * qui ne sont pas encore gardées. L'API Strava ne se garde pas plus de 7 jours (ADR 0028) : ces chemins, si.
 */
export default async function ImportRunsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [strava, receipts, starts] = await Promise.all([stravaStatus(pool), listReceipts(pool, 1), recentRunStarts(pool)]);
  const cached = strava.connector?.enabled ? (await listStravaActivities(pool)).filter((a) => isStravaRun(a.sportType)) : [];
  const unkept = unkeptActivities(cached, starts);
  const last = receipts[0] ?? null;
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/sport">Sport</Link> / <Link href="/sport/course">Course</Link>
        </p>
        <h1 className="page-title">Importer des courses</h1>
        <p className="tiny soft">
          Trois chemins. Une sortie déjà là n&apos;est jamais doublée : elle reçoit seulement ce qui lui manquait (trace, dénivelé).
        </p>
      </div>

      <div className="g">
        {strava.connector?.enabled && (
          <Panel
            id="pas-gardees"
            title="Vues chez Strava, pas encore gardées"
            span={12}
            aside={unkept.length ? <b>{unkept.length}</b> : undefined}
          >
            {unkept.length === 0 ? (
              <Empty>Toutes les courses des 7 derniers jours vues chez Strava sont gardées dans SYLAS.</Empty>
            ) : (
              <div className="stack">
                <p className="tiny soft">
                  SYLAS n&apos;a le droit de montrer les données de Strava que 7 jours. Pour garder ces courses, elles doivent arriver par
                  Apple Santé ou par leur fichier. La veille de leur disparition, à 18 h, une notification te le rappelle.
                </p>
                <ul className="list">
                  {unkept.map((a) => (
                    <li key={a.id}>
                      <b>{a.name}</b>
                      <span className="tiny muted">
                        {a.distanceM ? ` · ${formatDistance(a.distanceM)}` : ""} · {formatDay(localDate(a.startedAt))} ·{" "}
                        {a.daysLeft === 0
                          ? "disparaît de SYLAS aujourd'hui"
                          : a.daysLeft === 1
                            ? "disparaît de SYLAS demain"
                            : `disparaît de SYLAS dans ${a.daysLeft} jours`}
                      </span>{" "}
                      <a href={stravaActivityUrl(a.id)} className="tiny" rel="noreferrer">
                        Ouvrir chez Strava pour exporter le GPX
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>
        )}

        <Panel id="fichiers" title="Fichier d'une sortie" span={12}>
          <div className="stack">
            <p className="tiny soft">
              Sur strava.com, ouvre la sortie, puis « … » › « Exporter le GPX ». Dépose le fichier ici, un ou plusieurs. La sortie est créée
              avec sa trace, ou complète celle venue d&apos;Apple Santé.
            </p>
            <ActivityFilesImport
              sports={SPORT_IDS.map((s) => ({ id: s, label: SPORTS[s].label }))}
              maxMb={Math.floor(ACTIVITY_FILE_MAX_BYTES / (1024 * 1024))}
            />
          </div>
        </Panel>

        <Panel id="apple-sante" title="Apple Santé (automatique)" span={6}>
          <div className="stack">
            <p className="tiny soft">
              Strava écrit tes courses dans Santé (« Envoyer à Santé »), puis l&apos;iPhone les envoie à SYLAS tout seul.
            </p>
            <p>
              {last ? (
                <>
                  <b>Dernier envoi :</b> {formatAgo(last.receivedAt)} · {last.workoutsCreated} nouvelle{last.workoutsCreated > 1 ? "s" : ""}{" "}
                  séance{last.workoutsCreated > 1 ? "s" : ""}.
                </>
              ) : (
                <>Aucun envoi reçu pour l&apos;instant.</>
              )}
            </p>
            <details>
              <summary className="tiny">Rattraper des jours manquants : le geste sur l&apos;iPhone</summary>
              <ol className="tiny soft" style={{ marginTop: 8, paddingLeft: 18 }}>
                <li>Dans Strava : Réglages › Applications › Santé, « Envoyer à Santé » activé.</li>
                <li>
                  Dans Health Auto Export : ouvre l&apos;automatisation de SYLAS, puis « Exporter maintenant » sur la période qui manque.
                </li>
                <li>Reviens ici : le dernier envoi se met à jour. Un renvoi ne double rien.</li>
              </ol>
            </details>
            <p className="tiny">
              <Link href="/reglages/sport">Réglages › Sport</Link> : les derniers envois en détail.
            </p>
            <div className="cluster">
              <Link className="btn small" href="/sante/mesures/import#t-apple">
                Importer tout l&apos;historique de l&apos;app Santé
              </Link>
            </div>
          </div>
        </Panel>

        <Panel id="archive" title="Archive Strava complète" span={6}>
          <div className="stack">
            <p className="tiny soft">
              Tout ton historique, avec les traces : Strava › Réglages › Mon compte › « Télécharger vos données ». Dépose le
              <span className="mono"> .zip</span> reçu par mail : il est ouvert sur cet appareil, seules les activités choisies partent vers
              SYLAS. Un nouvel import ne double rien.
            </p>
            <StravaArchiveImport sports={SPORT_IDS.map((s) => ({ id: s, label: SPORTS[s].label }))} />
            <p className="tiny soft">
              Sur le Mac de SYLAS, la commande reste possible : <span className="mono">docs/runbooks/importer-archive-strava.md</span>.
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
