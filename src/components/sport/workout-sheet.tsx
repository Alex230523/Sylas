import Link from "@/components/link";
import { formatLongDateTime, formatDay } from "@/components/format";
import { localDate } from "@/lib/time";
import { feelingLabel, formatDistance, formatDuration, formatPace, sportLabel } from "@/domains/sport/format";
import { comparisonSentence, type WorkoutSheetData } from "@/domains/sport/workout-sheet";
import { WorkoutNotes, WorkoutTrackMap } from "./workout-sheet-parts";

/**
 * Fiche d'une séance (refonte du 30/12/2026) : le tracé, les chiffres, le profil, la note et la comparaison
 * avec la fois d'avant, sur un seul écran. Elle s'ouvre en fenêtre depuis une liste de séances, ou en page.
 * Corriger et relier la séance se fait toujours sur sa page complète.
 */
export function WorkoutSheet({ data, titleId, mapInstalled }: { data: WorkoutSheetData; titleId: string; mapInstalled: boolean }) {
  const { workout: w, coordinates, profile, comparison } = data;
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
