import { notFound } from "next/navigation";
import Link from "@/components/link";
import { formatDay, formatLongDateTime } from "@/components/format";
import { Empty, Panel, LinkButton } from "@/components/hud";
import { compareRows, compareSentence, loadCompare, splitSentence } from "@/domains/sport/compare";
import { formatRaceTime, targetPace } from "@/domains/sport/progress";
import { formatDistance, formatDuration, sportLabel } from "@/domains/sport/format";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — comparer deux séances" };

/**
 * Comparer deux séances au choix (idée retenue par Alex le 30/12/2026) : `?a=` la séance de départ, `?b=`
 * celle qu'on lui compare. Sans `b`, la page propose les dernières séances du même sport.
 */
export default async function ComparePage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  await requireOwnerPage();
  const { a: aId, b: bId } = await searchParams;
  const data = aId ? await loadCompare(getPool(), getKeyring(), aId, bId ?? null) : null;
  if (!data) notFound();
  const { a, b, choices, splits } = data;
  const gap = (seconds: number) => (seconds < 60 ? `${seconds} s` : formatRaceTime(seconds));
  const rows = b ? compareRows(a, b) : [];
  const sentence = b ? compareSentence(a, b) : null;
  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <LinkButton href={`/sport/seances/${a.id}/fiche`} icon="back">
            {a.title}
          </LinkButton>
        </p>
        <h1 className="page-title">Comparer deux séances</h1>
        <p className="page-intro">
          Les mêmes chiffres côte à côte. Un écart n&apos;est pas un jugement : le terrain, la météo et la forme comptent.
        </p>
      </div>
      <div className="g">
        {b && (
          <Panel id="comparaison" title="Côte à côte" span={12}>
            <div className="stack">
              {sentence && <p style={{ margin: 0 }}>{sentence}</p>}
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Comparaison des deux séances">
                <table className="table">
                  <caption className="sr">Chiffres des deux séances et leur écart</caption>
                  <thead>
                    <tr>
                      <th scope="col">Mesure</th>
                      <th scope="col">
                        <span className="inline-links">
                          <Link href={`/sport/seances/${a.id}/fiche`}>{a.title}</Link>
                        </span>
                        <span className="tiny muted"> · {formatLongDateTime(a.startedAt)}</span>
                      </th>
                      <th scope="col">
                        <span className="inline-links">
                          <Link href={`/sport/seances/${b.id}/fiche`}>{b.title}</Link>
                        </span>
                        <span className="tiny muted"> · {formatLongDateTime(b.startedAt)}</span>
                      </th>
                      <th scope="col">Écart</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <th scope="row">{r.label}</th>
                        <td className="mono">{r.a}</td>
                        <td className="mono">{r.b}</td>
                        <td className="tiny">{r.delta}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length === 0 && <Empty>Ces deux séances n&apos;ont aucune mesure en commun.</Empty>}
              <p className="tiny soft" style={{ margin: 0 }}>
                L&apos;écart est celui de la première séance par rapport à la seconde.{" "}
                <Link href={`/sport/comparer?a=${b.id}&b=${a.id}`}>Inverser</Link>
              </p>
            </div>
          </Panel>
        )}
        {b && (
          <Panel id="kilometres" title="Kilomètre par kilomètre" span={12} aside={splits ? <b>{splits.rows.length}</b> : undefined}>
            {!splits ? (
              <Empty>
                Pas de comparaison kilomètre par kilomètre : il faut que les deux séances aient été importées avec leurs heures (fichier,
                montre). Redépose le fichier d&apos;une sortie plus ancienne pour lui donner son détail.
              </Empty>
            ) : (
              <div className="stack">
                <p style={{ margin: 0 }}>{splitSentence(splits)}</p>
                <div className="table-wrap" tabIndex={0} role="region" aria-label="Comparaison kilomètre par kilomètre">
                  <table className="table">
                    <caption className="sr">Allure de chaque kilomètre des deux séances et leur écart</caption>
                    <thead>
                      <tr>
                        <th scope="col">Km</th>
                        <th scope="col">La première</th>
                        <th scope="col">La seconde</th>
                        <th scope="col">Écart</th>
                      </tr>
                    </thead>
                    <tbody>
                      {splits.rows.map((r) => (
                        <tr key={r.km}>
                          <th scope="row">{r.km}</th>
                          <td className="mono">
                            {targetPace(1000, r.a)}
                            {r.hrA ? <span className="tiny muted"> · {r.hrA} bpm</span> : null}
                          </td>
                          <td className="mono">
                            {targetPace(1000, r.b)}
                            {r.hrB ? <span className="tiny muted"> · {r.hrB} bpm</span> : null}
                          </td>
                          <td className="tiny">
                            {Math.abs(r.delta) < 3 ? "même rythme" : `${gap(Math.abs(r.delta))} ${r.delta < 0 ? "de moins" : "de plus"}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="tiny soft" style={{ margin: 0 }}>
                  Les kilomètres entiers que les deux séances ont en commun, dans l&apos;ordre. Ce ne sont pas forcément les mêmes endroits
                  : deux parcours différents se comparent au rythme, pas au terrain.
                </p>
              </div>
            )}
          </Panel>
        )}
        <Panel
          id="choisir"
          title={b ? "Comparer avec une autre" : `Avec quelle séance comparer « ${a.title} » ?`}
          span={12}
          aside={<b>{choices.length}</b>}
        >
          {choices.length === 0 ? (
            <Empty>Aucune autre séance de {sportLabel(a.sport).toLowerCase()} pour l&apos;instant.</Empty>
          ) : (
            <ul className="list" aria-label="Séances à comparer">
              {choices.map((c) => (
                <li key={c.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <span className="inline-links">
                    <Link href={`/sport/comparer?a=${a.id}&b=${c.id}`} aria-current={b?.id === c.id ? "true" : undefined}>
                      {c.title}
                    </Link>{" "}
                    <span className="tiny muted">{formatDay(c.day)}</span>
                  </span>
                  <span className="mono tiny">
                    {formatDuration(c.durationSeconds)}
                    {c.distanceM ? ` · ${formatDistance(c.distanceM)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="tiny soft" style={{ marginTop: 8 }}>
            Les vingt dernières séances du même sport.
          </p>
        </Panel>
      </div>
    </div>
  );
}
