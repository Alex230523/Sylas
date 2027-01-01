import Link from "@/components/link";
import { formatDateTime } from "@/components/format";
import { Empty, LinkButton, Panel } from "@/components/hud";
import { ForgetWatch } from "@/components/home/settings";
import { Watchlist } from "@/components/home/watchlist";
import { listWatchlist, WATCHLIST_KINDS, type WatchlistKind } from "@/domains/streameo/watchlist";
import { durationLabel, MEDIA_KIND_LABELS, mediaLabel, progressPct } from "@/domains/streameo/format";
import { listHistory, listProfiles, listResume, mediaStats } from "@/domains/streameo/watch";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { ScrollTabs } from "@/components/scroll-tabs";

export const metadata = { title: "Streameo" };

/**
 * Streameo (lot 9, ADR 0035) : reprise de lecture, historique et chiffres de
 * l'année, par profil. Tout vient des événements que Streameo envoie (contrat
 * Streameo v1) ; aucune image ni vidéo n'est gardée par SYLAS.
 */
export default async function StreameoPage({ searchParams }: { searchParams: Promise<{ profil?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const { profil } = await searchParams;
  const profiles = await listProfiles(pool);
  const profileId = profiles.some((p) => p.id === profil) ? profil : undefined;
  const today = localDate();
  const year = Number(today.slice(0, 4));
  const [resume, history, stats, watchlist] = await Promise.all([
    listResume(pool, { profileId }),
    listHistory(pool, { profileId, limit: 100 }),
    mediaStats(pool, year),
    listWatchlist(pool),
  ]);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Streameo</h1>
          <p className="page-intro">Ce que tu regardes sur Streameo : où tu en es, ce que tu as fini, et tes chiffres de l&apos;année.</p>
        </div>
        <LinkButton href="/reglages/streameo" icon="settings">
          Réglages
        </LinkButton>
      </div>

      {profiles.length > 1 && (
        <ScrollTabs label="Profils">
          <Link href="/streameo" aria-current={!profileId ? "page" : undefined}>
            Tous
          </Link>
          {profiles.map((p) => (
            <Link key={p.id} href={`/streameo?profil=${encodeURIComponent(p.id)}`} aria-current={profileId === p.id ? "page" : undefined}>
              {p.name}
            </Link>
          ))}
        </ScrollTabs>
      )}

      {profiles.length === 0 ? (
        <Panel id="brancher" title="Streameo">
          <Empty>
            Streameo n&apos;a encore rien envoyé. Crée un jeton de portée « Streameo » dans{" "}
            <Link href="/reglages/raccourcis">Réglages › Raccourcis et jetons</Link>, puis donne-le à Streameo (contrat Streameo v1, voir{" "}
            <Link href="/reglages/streameo">Réglages › Streameo</Link>).
          </Empty>
        </Panel>
      ) : (
        <div className="g">
          <Panel id="chiffres" title={`En ${year}`} span={4}>
            <ul className="list" style={{ gap: 6 }}>
              <li className="row">
                <span>Films vus</span>
                <span className="mono">{stats.filmsThisYear}</span>
              </li>
              <li className="row">
                <span>Épisodes vus</span>
                <span className="mono">{stats.episodesThisYear}</span>
              </li>
              <li className="row">
                <span>Heures regardées (vidéos finies)</span>
                <span className="mono">{stats.hoursThisYear}</span>
              </li>
              <li className="row">
                <span>Profils</span>
                <span className="mono">{stats.profiles}</span>
              </li>
            </ul>
            <p className="tiny soft" style={{ marginTop: 8 }}>
              Les films comptent pour le <Link href="/hall-of-fame">Hall of Fame</Link> (récap de l&apos;année, trophées à 10, 25, 50
              films…).
            </p>
          </Panel>

          <Panel id="reprendre" title="Reprendre" aside={<b>{resume.length}</b>} span={8}>
            {resume.length === 0 ? (
              <Empty>Rien en cours.</Empty>
            ) : (
              <ul className="list" style={{ gap: 12 }}>
                {resume.map((w) => {
                  const pct = progressPct(w.positionSeconds, w.durationSeconds);
                  const label = mediaLabel(w);
                  return (
                    <li key={w.id} className="row">
                      <span className="stack" style={{ gap: 4 }}>
                        {w.url ? (
                          <a href={w.url} target="_blank" rel="noreferrer noopener">
                            {label}
                          </a>
                        ) : (
                          <span>{label}</span>
                        )}
                        <span className="tiny soft">
                          {MEDIA_KIND_LABELS[w.kind]} · {w.profileName} · {durationLabel(w.positionSeconds)}
                          {w.durationSeconds ? ` sur ${durationLabel(w.durationSeconds)}` : ""} · {formatDateTime(w.lastEventAt)}
                        </span>
                        {pct !== null && (
                          <progress max={100} value={pct} aria-label={`Vu à ${pct} % : ${label}`} style={{ width: "100%" }}>
                            {pct} %
                          </progress>
                        )}
                      </span>
                      <ForgetWatch id={w.id} title={label} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel id="historique" title="Historique" aside={<b>{history.length}</b>} span={12}>
            {history.length === 0 ? (
              <Empty>Aucune vidéo finie pour l&apos;instant.</Empty>
            ) : (
              <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Vidéos finies, la plus récente d'abord">
                <table className="table">
                  <caption className="sr">Vidéos finies, la plus récente d&apos;abord</caption>
                  <thead>
                    <tr>
                      <th scope="col">Vidéo</th>
                      <th scope="col">Type</th>
                      <th scope="col">Profil</th>
                      <th scope="col">Durée</th>
                      <th scope="col">Finie le</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h, i) => (
                      <tr key={`${h.id}-${i}`}>
                        <td>{mediaLabel(h)}</td>
                        <td>{MEDIA_KIND_LABELS[h.kind]}</td>
                        <td>{h.profileName}</td>
                        <td className="mono">{h.durationSeconds ? durationLabel(h.durationSeconds) : "—"}</td>
                        <td className="mono">{formatDateTime(h.finishedOn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* « À voir » ne dépend pas de ce que Streameo envoie : la liste se tient ici, même avant le branchement. */}
      <div className="g">
        <Panel id="a-voir" title="À voir" aside={<b>{watchlist.filter((w) => !w.seen).length}</b>} span={12}>
          <Watchlist
            today={today}
            kinds={(Object.keys(WATCHLIST_KINDS) as WatchlistKind[]).map((id) => ({ id, label: WATCHLIST_KINDS[id] }))}
            items={watchlist.map((w) => ({
              id: w.id,
              title: w.title,
              kindLabel: WATCHLIST_KINDS[w.kind],
              note: w.note,
              plannedOn: w.plannedOn,
              seen: w.seen,
            }))}
          />
        </Panel>
      </div>
    </div>
  );
}
