import Link from "@/components/link";
import { formatLongDateTime, formatDay } from "@/components/format";
import { localDate } from "@/lib/time";
import { feelingLabel, formatDistance, formatDuration, formatPace, sportLabel } from "@/domains/sport/format";
import { formatRaceTime, targetPace } from "@/domains/sport/progress";
import { splitExtremes, zoneTimes, type Split } from "@/domains/sport/splits";
import { comparisonSentence, type WorkoutSheetData } from "@/domains/sport/workout-sheet";
import { WorkoutNotes, WorkoutTrackMap } from "./workout-sheet-parts";

/**
 * Fiche d'une séance (refonte du 30/12/2026) : le tracé, les chiffres, le profil, la note et la comparaison
 * avec la fois d'avant, sur un seul écran. Elle s'ouvre en fenêtre depuis une liste de séances, ou en page.
 * Corriger et relier la séance se fait toujours sur sa page complète.
 */
export function WorkoutSheet({ data, titleId, mapInstalled }: { data: WorkoutSheetData; titleId: string; mapInstalled: boolean }) {
  const { workout: w, coordinates, profile, comparison, detail, maxHr } = data;
  const pace = formatPace(w.sport, w.durationSeconds, w.distanceM);
  const facts: [string, string, string?][] = [];
  if (w.distanceM) facts.push(["Distance", formatDistance(w.distanceM)]);
  if (w.durationSeconds) facts.push(["Temps", formatDuration(w.durationSeconds)]);
  if (pace) facts.push(["Allure", pace]);
  if (w.avgHr) facts.push(["Cardio", `${w.avgHr} bpm`, w.maxHr ? `maximum ${w.maxHr}` : undefined]);
  if (w.elevationGainM) facts.push(["Dénivelé", `+ ${w.elevationGainM} m`]);
  if (w.activeKcal) facts.push(["Énergie", `${w.activeKcal} kcal`]);
  if (feelingLabel(w.feeling)) facts.push(["Ressenti", feelingLabel(w.feeling)!]);
  if (w.equipmentName) facts.push(["Matériel", w.equipmentName]);
  if (w.routineName) facts.push(["Séance", w.routineName, w.light ? "version allégée" : undefined]);
  const sentence = comparison ? comparisonSentence(comparison) : null;
  return (
    <div className="stack workout-sheet">
      <div>
        <p className="lbl">
          <span>
            {sportLabel(w.sport)} · {formatLongDateTime(w.startedAt)}
            {w.fromAppleHealth ? " · montre" : ""}
          </span>
        </p>
        <h1 id={titleId} className="page-title" style={{ fontSize: 28 }}>
          {w.title}
        </h1>
      </div>

      {coordinates && mapInstalled ? (
        <div className="workout-sheet-map">
          <WorkoutTrackMap id={w.id} label={w.title} coordinates={coordinates} />
        </div>
      ) : coordinates ? (
        <p className="tiny soft">Le tracé est enregistré ; il s&apos;affichera quand la carte hors ligne sera posée sur le NAS.</p>
      ) : (
        <p className="tiny soft">Pas de tracé pour cette séance : il vient de la montre ou d&apos;un fichier importé (GPX, TCX, FIT).</p>
      )}

      {facts.length > 0 && (
        <dl className="workout-sheet-facts">
          {facts.map(([label, value, sub]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <b>{value}</b>
                {sub && <span className="tiny muted"> {sub}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {profile && <ElevationProfile points={profile} />}

      {detail && detail.splits.length > 0 && <Splits splits={detail.splits} />}
      {detail?.hr && maxHr && <Zones hr={detail.hr} maxHr={maxHr} />}

      {comparison && sentence && (
        <div className="workout-sheet-compare">
          <h2 className="lbl">
            <span>Comparée à la fois d&apos;avant</span>
          </h2>
          <p>
            Par rapport à{" "}
            <span className="inline-links">
              <Link href={`/sport/seances/${comparison.previous.id}/fiche`}>{comparison.previous.title}</Link>
            </span>{" "}
            ({formatDay(localDate(comparison.previous.startedAt))}) : {sentence}
          </p>
        </div>
      )}

      {/* Pas de clé liée à la note : enregistrer la changerait, le formulaire serait recréé et « Note enregistrée. »
          disparaîtrait dès la page relue (une demi-seconde à l'écran ; test instable du 30/12/2026). */}
      <WorkoutNotes id={w.id} notes={w.notes} />

      <p className="cluster">
        <Link className="btn" href={`/sport/seances/${w.id}`}>
          Corriger ou relier la séance
        </Link>
        {w.status === "done" && (
          <Link className="btn" href={`/sport/comparer?a=${w.id}`}>
            Comparer avec une autre séance
          </Link>
        )}
      </p>
    </div>
  );
}

/** Profil d'altitude : une courbe simple, avec son équivalent texte. */
function ElevationProfile({ points }: { points: { km: number; ele: number }[] }) {
  const km = points[points.length - 1]!.km;
  const min = Math.min(...points.map((p) => p.ele));
  const max = Math.max(...points.map((p) => p.ele));
  const span = Math.max(1, max - min);
  const line = points.map((p) => `${((p.km / km) * 600).toFixed(1)},${(100 - ((p.ele - min) / span) * 90).toFixed(1)}`).join(" ");
  return (
    <div>
      <h2 className="lbl">
        <span>Profil</span>
        <span className="tiny">
          de {Math.round(min)} m à {Math.round(max)} m
        </span>
      </h2>
      <svg
        className="workout-sheet-profile"
        viewBox="0 0 600 104"
        preserveAspectRatio="none"
        role="img"
        aria-label={`Profil d'altitude sur ${km.toFixed(1).replace(".", ",")} km : de ${Math.round(min)} à ${Math.round(max)} mètres`}
      >
        <polygon points={`0,104 ${line} 600,104`} />
        <polyline points={line} />
      </svg>
    </div>
  );
}

/** L'allure kilomètre par kilomètre : une barre par kilomètre (plus courte = plus rapide) et un tableau, qui dit la même chose. */
function Splits({ splits }: { splits: Split[] }) {
  const { fastest, slowest } = splitExtremes(splits);
  const pace = (s: Split) => (s.meters > 0 ? s.seconds / (s.meters / 1000) : 0);
  const slowestPace = Math.max(...splits.map(pace), 1);
  const hasHr = splits.some((s) => s.hr !== null);
  const hasGain = splits.some((s) => s.gain !== null);
  return (
    <div>
      <h2 className="lbl">
        <span>Allure au kilomètre</span>
        <span className="tiny">
          {splits.length} kilomètre{splits.length > 1 ? "s" : ""}
        </span>
      </h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Allure au kilomètre">
        <table className="table split-table">
          <caption className="sr">Temps, allure{hasHr ? ", cardio" : ""} de chaque kilomètre</caption>
          <thead>
            <tr>
              <th scope="col">Km</th>
              <th scope="col">Allure</th>
              <th scope="col">Temps</th>
              {hasHr && <th scope="col">Cardio</th>}
              {hasGain && <th scope="col">D+</th>}
            </tr>
          </thead>
          <tbody>
            {splits.map((s) => {
              const partial = s.meters < 990;
              const mark = s.km === fastest ? "le plus rapide" : s.km === slowest ? "le plus lent" : null;
              return (
                <tr key={s.km} data-mark={s.km === fastest ? "fast" : s.km === slowest ? "slow" : undefined}>
                  <th scope="row">
                    {s.km}
                    {partial && <span className="tiny muted"> ({s.meters} m)</span>}
                  </th>
                  <td className="mono">
                    {targetPace(s.meters, s.seconds)}
                    {mark && <span className="tiny muted"> · {mark}</span>}
                    <span
                      className="split-bar"
                      aria-hidden="true"
                      style={{ width: `${Math.max(8, Math.round((pace(s) / slowestPace) * 100))}%` }}
                    />
                  </td>
                  <td className="mono">{formatRaceTime(s.seconds)}</td>
                  {hasHr && <td className="mono">{s.hr ? `${s.hr} bpm` : "—"}</td>}
                  {hasGain && <td className="mono">{s.gain !== null ? `+ ${s.gain} m` : "—"}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="tiny soft" style={{ margin: 0 }}>
        Calculé à l&apos;import, d&apos;après les heures des points de la trace. Les arrêts de plus de 30 secondes ne comptent pas.
      </p>
    </div>
  );
}

/** Le temps passé dans chaque zone cardiaque, d'après la fréquence maximale observée. */
function Zones({ hr, maxHr }: { hr: number[]; maxHr: number }) {
  const zones = zoneTimes(hr, maxHr);
  if (zones.every((z) => z.seconds === 0)) return null;
  return (
    <div>
      <h2 className="lbl">
        <span>Zones cardiaques</span>
        <span className="tiny">maximum observé : {maxHr} bpm</span>
      </h2>
      <ul className="zone-list" aria-label="Temps passé dans chaque zone cardiaque">
        {zones.map((z) => (
          <li key={z.id} data-zone={z.id}>
            <span>
              <b>{z.label}</b> <span className="tiny muted">{z.hint}</span>
            </span>
            <span className="zone-track" aria-hidden="true">
              <span className="zone-fill" style={{ width: `${Math.round(z.share * 100)}%` }} />
            </span>
            <span className="mono tiny">
              {formatDuration(z.seconds)} · {Math.round(z.share * 100)} % · {z.toBpm ? `${z.fromBpm} à ${z.toBpm}` : `${z.fromBpm} et plus`}
            </span>
          </li>
        ))}
      </ul>
      <p className="tiny soft" style={{ margin: 0 }}>
        Cinq zones à 60, 70, 80 et 90 % de ta fréquence la plus haute mesurée sur une séance des douze derniers mois. Une estimation
        (tranches de 5 battements), pas une mesure médicale.
      </p>
    </div>
  );
}
