import Link from "@/components/link";
import { formatDay, formatTime } from "@/components/format";
import { AddMenu, DialogButton } from "@/components/add-menu";
import { Empty, Panel, LinkButton, LinkButtons } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { TrendChart } from "@/components/charts/trend-chart";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { addDays, localDate, localTime } from "@/lib/time";
import { DeleteRecordButton } from "@/components/health/forms";
import { LimbFigure } from "@/components/health/limb-figure";
import { ObservationForm } from "@/components/health/observation-form";
import { SleepEnvironmentForm } from "@/components/health/sleep-environment-form";
import {
  compareFullDays,
  comparePeriods,
  dailyValues,
  formatDelta,
  formatObservation,
  limbTable,
  MEASURES,
  NATURE_LABELS,
  SEGMENT_LABELS,
  type ObservationKind,
} from "@/domains/health/catalog";
import { formatHours, formatMetric, type ScalarMetricKind } from "@/domains/health/measures";
import { earliestHealthDay, readMetric } from "@/domains/health/metrics";
import { resolvePeriod, type PresetKey } from "@/domains/health/periods";
import { getTodayTiles } from "@/domains/health/today-tiles";
import { HEALTH_TILES, MAX_HEALTH_TILES } from "@/lib/health-tiles";
import { TodayTilesForm } from "@/components/health/today-tiles-form";
import { afterSessionSplit, MIN_DAYS_PER_GROUP } from "@/domains/health/session-recovery";
import { workoutFacts } from "@/domains/sport/workouts";
import { getSleepEnvironment, MIN_NIGHTS_PER_HALF, nightHalves, sleepEnvironmentReport } from "@/domains/health/sleep-environment";
import { AMBIENT_CLASSES, listTrackedSensors } from "@/domains/home/sensor-history";
import { preferAuthority, readAuthority } from "@/domains/health/authority";
import { readObservations, type Observation, type ObservationSource } from "@/domains/health/observations";
import { lastIgnoredDetails } from "@/domains/sport/apple-health";
import { describeIgnored } from "@/domains/sport/health-export";
import { describeReadiness } from "@/domains/sport/readiness";
import { getReadiness } from "@/domains/sport/readiness-store";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { ScrollTabs } from "@/components/scroll-tabs";

export const metadata = { title: "Mesures" };

const SCALARS: { kind: ScalarMetricKind; label: string }[] = [
  { kind: "hrv", label: "VFC" },
  { kind: "resting_hr", label: "Pouls au repos" },
  { kind: "steps", label: "Pas" },
  { kind: "mindful", label: "Pleine conscience" },
  { kind: "active_energy", label: "Énergie active" },
  { kind: "body_battery", label: "Body Battery" },
];

/** Composition corporelle et cardiovasculaire (ADR 0058) : seulement les sortes qu'une source branchée peut envoyer. */
// L'indice de graisse viscérale d'une marque est masqué par défaut (catalogue) : il n'est pas dans cette liste.
const BODY_KINDS: ObservationKind[] = [
  "body_fat_pct",
  "lean_mass",
  "muscle_mass",
  "skeletal_muscle_mass",
  "bone_mineral_mass",
  "body_water_pct",
  "basal_metabolic_rate",
  "bmi",
  "waist",
  "height",
];
const CARDIO_KINDS: ObservationKind[] = ["spo2", "respiratory_rate"];
const ENTRY_LABELS: Record<ObservationSource, string> = {
  apple_health: "Apple Santé",
  garmin: "Garmin",
  file: "Fichier importé",
  manual: "Saisie",
};
const WHEN = new Intl.DateTimeFormat("fr-BE", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});
/** Une saisie n'a pas d'appareil à nommer ; pour le reste, un appareil inconnu est dit inconnu. */
const provenance = (o: Observation) =>
  o.source === "manual"
    ? ENTRY_LABELS.manual
    : o.origin
      ? `${ENTRY_LABELS[o.source]} · ${o.origin}`
      : `${ENTRY_LABELS[o.source]} · appareil non précisé`;

const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/**
 * Mesures d'Apple Santé (lot 5, ADR 0024 et 0028) : sommeil, variabilité
 * cardiaque, pouls au repos, pas, pleine conscience, énergie active et
 * poids. Zone santé : connexion de moins de 30 minutes, chaque ouverture
 * notée à l'audit (sans contenu). Les valeurs sont chiffrées dans la base.
 */
const PERIOD_LABELS: Record<PresetKey, string> = { "7": "7 jours", "30": "30 jours", "90": "90 jours", "365": "1 an" };

export default async function MeasuresPage({ searchParams }: { searchParams: Promise<{ periode?: string; du?: string; au?: string }> }) {
  const session = await requireOwnerPage();
  const pool = getPool();
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return (
      <div className="stack">
        <div>
          <h1 className="page-title">Mesures</h1>
          <p className="page-intro">
            Zone protégée : les mesures d&apos;Apple Santé ne s&apos;affichent qu&apos;après une confirmation de moins de 30 minutes.
          </p>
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

  await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "mesures" } });
  const keyring = getKeyring();
  const today = localDate();
  const from = addDays(today, -29);
  // Les courbes : une durée courante, tout l'historique ou deux dates (le tableau garde les 30 derniers jours, le poids une année).
  const period = resolvePeriod(await searchParams, today, await earliestHealthDay(pool));
  const chartFrom = period.from;
  const chartTo = period.to;
  // La période d'avant, de même durée, pour comparer ; rien avant « tout l'historique ».
  const previousFrom = period.previousFrom;
  const wideFrom = previousFrom ?? chartFrom;
  const yearAgo = addDays(today, -364);
  const all = await readObservations(pool, keyring, { from: wideFrom < yearAgo ? wideFrom : yearAgo, to: today });
  const observations = all.filter((o) => o.day >= addDays(today, -364));
  // ADR 0065 : pour la valeur d'un jour, la source qui fait foi compte seule quand elle a mesuré ce jour-là.
  // Le tableau « à leur heure » et les prises de tension gardent tout.
  const authority = await readAuthority(pool, keyring);
  const ruled = preferAuthority(all, authority);
  const ruledYear = ruled.filter((o) => o.day >= addDays(today, -364));
  const comparisonOf = (kind: ObservationKind) =>
    previousFrom &&
    comparePeriods(
      dailyValues(
        kind,
        ruled.filter((o) => o.kind === kind && o.segment === ""),
      ).flatMap((p) => (typeof p.value === "number" ? [{ day: p.day, value: p.value }] : [])),
      previousFrom,
      chartFrom,
      chartTo,
    );
  const ofKind = (kind: ObservationKind) => ruledYear.filter((o) => o.kind === kind && o.segment === "");
  const bodyKinds = BODY_KINDS.filter((kind) => ofKind(kind).length > 0);
  const cardioKinds = CARDIO_KINDS.filter((kind) => ofKind(kind).length > 0);
  const pressures = observations.filter((o) => o.kind === "blood_pressure" && o.segment === "");
  // Par membre : la dernière valeur de chacun sur un an, en suivant la source qui fait foi (ADR 0065).
  const limbs = limbTable(ruledYear);
  const ignoredLast = await lastIgnoredDetails(pool, keyring);
  const [sleep, weight, readiness, sleepChart, hrvChart, rhrChart, batteryChart, ...scalars] = await Promise.all([
    readMetric(pool, keyring, "sleep", from, today),
    readMetric(pool, keyring, "weight", addDays(today, -365), today),
    getReadiness(pool, today),
    readMetric(pool, keyring, "sleep", chartFrom, chartTo),
    readMetric(pool, keyring, "hrv", chartFrom, chartTo),
    readMetric(pool, keyring, "resting_hr", chartFrom, chartTo),
    readMetric(pool, keyring, "body_battery", chartFrom, chartTo),
    ...SCALARS.map((s) => readMetric(pool, keyring, s.kind, from, today)),
  ]);
  // Sommeil, VFC et pouls : la période affichée face à celle d'avant (moyenne des jours mesurés).
  const [sleepWide, hrvWide, rhrWide, stepsWide, energyWide] = await Promise.all([
    readMetric(pool, keyring, "sleep", wideFrom, chartTo),
    readMetric(pool, keyring, "hrv", wideFrom, chartTo),
    readMetric(pool, keyring, "resting_hr", wideFrom, chartTo),
    readMetric(pool, keyring, "steps", wideFrom, chartTo),
    readMetric(pool, keyring, "active_energy", wideFrom, chartTo),
  ]);
  // ADR 0062 : la fréquence cardiaque de la journée (le plus bas, la moyenne, le plus haut), sur les courbes et sur 30 jours.
  const heartWide = await readMetric(pool, keyring, "heart_rate", wideFrom < from ? wideFrom : from, today);
  const heartMeans = heartWide.filter((p) => p.day <= chartTo).map((p) => ({ day: p.day, value: p.value.avg }));
  const heartChart = heartMeans.filter((p) => p.day >= chartFrom);
  const heartByDay = new Map(heartWide.map((p) => [p.day, p.value]));
  const stepsChart = stepsWide.filter((p) => p.day >= chartFrom);
  const energyChart = energyWide.filter((p) => p.day >= chartFrom);
  // « Moyenne sur 30 jours », « sur tout l'historique », « du 1 au 15 mars ».
  // Sous 30 jours, une moyenne sur 7 jours lisserait presque toute la courbe : elle n'est pas tracée.
  const smooth = period.days >= 30;
  const periodPhrase =
    period.key === "tout"
      ? "sur tout l'historique"
      : period.key === "dates"
        ? `du ${formatDay(chartFrom)} au ${formatDay(chartTo)}`
        : `sur ${PERIOD_LABELS[period.key]}`;
  const compare = (points: { day: string; value: number }[]) =>
    previousFrom ? comparePeriods(points, previousFrom, chartFrom, chartTo) : null;
  const compareFull = (points: { day: string; value: number }[]) =>
    previousFrom ? compareFullDays(points, previousFrom, chartFrom, chartTo, today) : null;
  const versus = [
    {
      label: "Sommeil",
      compared: compare(sleepWide.map((p) => ({ day: p.day, value: p.value.asleepHours }))),
      format: (v: number) => formatHours(v),
      delta: (from: number, to: number) => `${to >= from ? "+" : "−"}${Math.round(Math.abs(to - from) * 60)} min`,
    },
    {
      label: "VFC",
      compared: compare(hrvWide),
      format: (v: number) => formatMetric("hrv", v),
      delta: (from: number, to: number) => `${to >= from ? "+" : "−"}${Math.round(Math.abs(to - from))} ms`,
    },
    {
      label: "Pouls au repos",
      compared: compare(rhrWide),
      format: (v: number) => formatMetric("resting_hr", v),
      delta: (from: number, to: number) => `${to >= from ? "+" : "−"}${Math.round(Math.abs(to - from))} bpm`,
    },
    {
      label: "Fréquence cardiaque (moyenne du jour)",
      compared: compare(heartMeans),
      format: (v: number) => `${Math.round(v)} bpm`,
      delta: (from: number, to: number) => `${to >= from ? "+" : "−"}${Math.round(Math.abs(to - from))} bpm`,
    },
    // Les pas et l'énergie s'additionnent au fil de la journée : aujourd'hui, encore partiel, ne compte pas.
    {
      label: "Pas (jours complets)",
      compared: compareFull(stepsWide),
      format: (v: number) => formatMetric("steps", v),
      delta: (from: number, to: number) => `${to >= from ? "+" : "−"}${formatMetric("steps", Math.abs(to - from))}`,
    },
    {
      label: "Énergie active (jours complets)",
      compared: compareFull(energyWide),
      format: (v: number) => formatMetric("active_energy", v),
      delta: (from: number, to: number) => `${to >= from ? "+" : "−"}${formatMetric("active_energy", Math.abs(to - from))}`,
    },
  ].filter((v) => v.compared);
  // ADR 0060 : nuits et air de la chambre, seulement si Alex l'a activé ; rien n'est lu des capteurs sinon.
  const [sleepEnvironment, trackedSensors] = await Promise.all([getSleepEnvironment(pool), listTrackedSensors(pool)]);
  const nightSensors = trackedSensors.filter((t) => sleepEnvironment.entityIds.includes(t.entityId));
  const nightReport =
    sleepEnvironment.enabled && nightSensors.length
      ? await sleepEnvironmentReport(
          pool,
          sleepChart,
          nightSensors.map((t) => t.entityId),
        )
      : null;
  // ADR 0063 : les nuits de chaque capteur coupées en deux moitiés égales, quand il y en a assez.
  const halves = nightReport
    ? nightSensors.flatMap((sensor) => {
        const split = nightHalves(nightReport.nights, sensor.entityId);
        return split ? [{ sensor, split }] : [];
      })
    : [];
  // ADR 0064 : les lendemains de séance face aux autres jours. Séances gardées par SYLAS (Apple Santé, saisie) : jamais le cache Strava.
  const sessionDays = new Set((await workoutFacts(pool, { from: addDays(chartFrom, -1), to: chartTo })).map((w) => w.day));
  const inPeriod = <T extends { day: string }>(points: T[]) => points.filter((p) => p.day >= chartFrom && p.day <= chartTo);
  const recovery = [
    {
      label: "Sommeil de la nuit qui suit",
      split: afterSessionSplit(
        inPeriod(sleepWide).map((p) => ({ day: p.day, value: p.value.asleepHours })),
        sessionDays,
        chartFrom,
        chartTo,
      ),
      format: (v: number) => formatHours(v),
    },
    {
      label: "VFC du lendemain",
      split: afterSessionSplit(hrvWide, sessionDays, chartFrom, chartTo),
      format: (v: number) => `${Math.round(v)} ms`,
    },
    {
      label: "Pouls au repos du lendemain",
      split: afterSessionSplit(rhrWide, sessionDays, chartFrom, chartTo),
      format: (v: number) => `${Math.round(v)} bpm`,
    },
  ].flatMap((r) => (r.split ? [{ ...r, split: r.split }] : []));
  const sessionDaysInPeriod = [...sessionDays].filter((day) => day >= chartFrom && day <= chartTo).length;
  const todayTiles = await getTodayTiles(pool);
  const ONE = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 });
  const byKind = new Map(SCALARS.map((s, i) => [s.kind, new Map(scalars[i]!.map((p) => [p.day, p.value]))]));
  const sleepByDay = new Map(sleep.map((p) => [p.day, p.value]));
  const days = Array.from({ length: 30 }, (_, i) => addDays(today, -i)).filter(
    (day) => sleepByDay.has(day) || heartByDay.has(day) || SCALARS.some((s) => byKind.get(s.kind)!.has(day)),
  );
  const week = (values: { day: string; value: number }[]) => average(values.filter((v) => v.day > addDays(today, -7)).map((v) => v.value));
  const month = (values: { day: string; value: number }[]) => average(values.map((v) => v.value));
  const sleepHours = sleep.map((p) => ({ day: p.day, value: p.value.asleepHours }));
  const closesAt = new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000);
  const trend = [
    { label: "Sommeil", week: week(sleepHours), month: month(sleepHours), format: (v: number) => formatHours(v) },
    { label: "VFC", week: week(scalars[0]!), month: month(scalars[0]!), format: (v: number) => formatMetric("hrv", v) },
    { label: "Pouls au repos", week: week(scalars[1]!), month: month(scalars[1]!), format: (v: number) => formatMetric("resting_hr", v) },
  ];

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Mesures</h1>
          <p className="page-intro">
            Zone ouverte jusqu&apos;à <span className="mono">{formatTime(closesAt)}</span>. Mesures envoyées par Apple Santé (et Garmin pour
            la Body Battery et la VFC) ; rien ne part chez Claude ni dans une notification.
          </p>
        </div>
        <div className="cluster">
          <LinkButton href="/sante/mesures/rapport">Rapport de suivi</LinkButton>
          <LinkButton href="/sante">Dossier de santé</LinkButton>
          <LinkButton href="/sante/appareils">Appareils</LinkButton>
          <LinkButton href="/reglages/sport">Brancher Apple Santé</LinkButton>
          <AddMenu
            entries={[
              {
                id: "mesure",
                label: "Une mesure",
                title: "Saisir une mesure",
                subtitle:
                  "Pour un appareil qui n'envoie rien à Apple Santé. La valeur est gardée telle que tu la lis, sans interprétation.",
                content: <ObservationForm today={today} now={localTime(new Date()).slice(0, 5)} />,
              },
              { id: "import", label: "Importer un fichier de mesures", href: "/sante/mesures/import" },
            ]}
          />
        </div>
      </div>

      {/* 01/01/2027 : les sauts dans la page sont des boutons, sur une ligne qui défile si l'écran est étroit. */}
      <LinkButtons label="Sections de la page">
        {[
          ["t-courbes", "Évolution"],
          ["t-composition", "Composition corporelle"],
          ["t-cardio", "Tension, oxygène et respiration"],
          ["t-nuits", "Nuits et air de la chambre"],
          ["t-seances", "Séances et récupération"],
          ["t-observations", "Observations"],
          ["t-tuiles", "Tuiles d'Aujourd'hui"],
          ["t-jours", "30 derniers jours"],
        ].map(([id, label]) => (
          <LinkButton key={id} href={`#${id}`}>
            {label}
          </LinkButton>
        ))}
      </LinkButtons>

      <section className="panel stack" aria-labelledby="t-courbes">
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <h2 id="t-courbes" className="lbl">
            <span>Évolution</span>
          </h2>
          <ScrollTabs label="Période des courbes">
            {(["7", "30", "90", "365"] as const).map((p) => (
              <Link key={p} href={`/sante/mesures?periode=${p}`} aria-current={period.key === p ? "page" : undefined}>
                {PERIOD_LABELS[p]}
              </Link>
            ))}
            <Link href="/sante/mesures?periode=tout" aria-current={period.key === "tout" ? "page" : undefined}>
              Tout
            </Link>
          </ScrollTabs>
        </div>
        <form className="cluster" method="get" action="/sante/mesures" aria-label="Choisir deux dates">
          <label className="field">
            <span>Du</span>
            <input className="input" type="date" name="du" max={today} defaultValue={period.key === "dates" ? chartFrom : ""} required />
          </label>
          <label className="field">
            <span>Au</span>
            <input className="input" type="date" name="au" max={today} defaultValue={period.key === "dates" ? chartTo : ""} required />
          </label>
          <button className="btn" type="submit">
            Afficher
          </button>
        </form>
        <p className="tiny soft">
          Courbes {periodPhrase}
          {period.key === "tout" ? ` (depuis le ${formatDay(chartFrom)})` : ""}.
          {period.capped ? " L'historique est plus long : seules les cinq dernières années sont tracées." : ""}
          {period.key === "tout" ? " Sans période d'avant, aucune comparaison n'est faite." : ""}
        </p>
        <div className="trend-grid-cards">
          <TrendChart
            title="Sommeil"
            kind="sleep_hours"
            points={sleepChart.map((p) => ({ day: p.day, value: p.value.asleepHours }))}
            from={chartFrom}
            to={chartTo}
            smooth={smooth}
          />
          <TrendChart title="Variabilité cardiaque (VFC)" kind="hrv" points={hrvChart} from={chartFrom} to={chartTo} smooth={smooth} />
          <TrendChart title="Pouls au repos" kind="resting_hr" points={rhrChart} from={chartFrom} to={chartTo} smooth={smooth} />
          {heartChart.length > 0 && (
            <TrendChart
              title="Fréquence cardiaque, moyenne du jour"
              kind="number"
              unit="bpm"
              points={heartChart}
              from={chartFrom}
              to={chartTo}
              smooth={smooth}
            />
          )}
          {batteryChart.length > 0 && (
            <TrendChart title="Body Battery (Garmin)" kind="body_battery" points={batteryChart} from={chartFrom} to={chartTo} />
          )}
          {stepsChart.length > 0 && (
            <TrendChart title="Pas" kind="steps" points={stepsChart} from={chartFrom} to={chartTo} smooth={smooth} />
          )}
          {energyChart.length > 0 && (
            <TrendChart title="Énergie active" kind="active_energy" points={energyChart} from={chartFrom} to={chartTo} smooth={smooth} />
          )}
          <TrendChart title="Poids, sur un an" kind="weight" points={weight} from={addDays(today, -364)} to={today} maxGap={45} />
        </div>
        {versus.length > 0 && (
          <div>
            <h3 className="tiny soft">Moyenne {periodPhrase}, face à la période d&apos;avant</h3>
            <ul className="list" style={{ gap: 6 }}>
              {versus.map((v) => (
                <li key={v.label} className="row">
                  <span>{v.label}</span>
                  <span className="mono tiny">
                    {v.format(v.compared!.current.mean)} ({v.compared!.current.days} jours mesurés) ·{" "}
                    {v.delta(v.compared!.previous.mean, v.compared!.current.mean)} ({v.compared!.previous.days} jours mesurés avant)
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="panel stack" aria-labelledby="t-composition">
        <h2 id="t-composition" className="lbl">
          <span>Composition corporelle</span>
        </h2>
        {bodyKinds.length === 0 ? (
          <Empty>
            Aucune mesure de composition reçue. Une balance qui écrit dans Apple Santé les envoie par Health Auto Export : ajoute « Body Fat
            Percentage », « Lean Body Mass » et « Body Mass Index » à l&apos;automatisation.
          </Empty>
        ) : (
          <>
            {authority.size > 0 && (
              <p className="tiny soft">
                Source qui fait foi :{" "}
                {[...authority.entries()].map(([kind, origin]) => `${MEASURES[kind].label.toLowerCase()} → « ${origin} »`).join(" ; ")}. Un
                jour où elle a mesuré, sa valeur compte seule ; les autres restent dans « Observations à leur heure ». Réglage dans{" "}
                <Link href="/sante/appareils">Santé › Appareils</Link>.
              </p>
            )}
            <p className="tiny soft">
              La graisse et la masse maigre d&apos;une balance sont des estimations par impédance (BIA) : la tendance compte plus
              qu&apos;une pesée. Un pourcentage et une masse ne s&apos;additionnent pas. Ce n&apos;est pas un avis médical.
            </p>
            <ul className="list" style={{ gap: 6 }}>
              {bodyKinds.map((kind) => {
                const [last, previous] = ofKind(kind);
                const compared = kind === "height" ? null : comparisonOf(kind);
                return (
                  <li key={kind} className="row" style={{ flexWrap: "wrap" }}>
                    <span>
                      {MEASURES[kind].label} <span className="tiny soft">({NATURE_LABELS[MEASURES[kind].nature]})</span>
                    </span>
                    <span className="mono tiny">
                      {formatObservation(kind, last!.value)} · {WHEN.format(last!.measuredAt)}
                      {previous && typeof previous.value === "number" && typeof last!.value === "number"
                        ? ` · ${formatDelta(kind as Exclude<ObservationKind, "blood_pressure">, previous.value, last!.value)} depuis le ${formatDay(previous.day)}`
                        : ""}
                      {compared && (
                        <span className="soft" style={{ display: "block" }}>
                          Moyenne {periodPhrase} : {formatObservation(kind, compared.current.mean)} ({compared.current.days} jours mesurés)
                          · {formatDelta(kind as Exclude<ObservationKind, "blood_pressure">, compared.previous.mean, compared.current.mean)}{" "}
                          par rapport à la période d&apos;avant ({compared.previous.days} jours mesurés)
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="trend-grid-cards">
              {bodyKinds
                .filter((kind) => kind !== "height")
                .map((kind) => (
                  <TrendChart
                    key={kind}
                    title={`${MEASURES[kind].label}, sur un an`}
                    kind="number"
                    unit={MEASURES[kind].unit}
                    points={dailyValues(kind, ofKind(kind)).map((p) => ({ day: p.day, value: p.value as number }))}
                    from={addDays(today, -364)}
                    to={today}
                    maxGap={45}
                  />
                ))}
            </div>
          </>
        )}
        {limbs ? (
          <div className="stack" role="group" aria-labelledby="t-membres">
            <h3 id="t-membres" className="tiny soft">
              Par membre : dernière valeur de chacun
            </h3>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Mesures par membre">
              <table className="table">
                <caption className="sr">Dernière valeur de chaque mesure, par membre</caption>
                <thead>
                  <tr>
                    <th scope="col">Membre</th>
                    {limbs.kinds.map((kind) => (
                      <th key={kind} scope="col" className="num">
                        {MEASURES[kind].label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {limbs.rows.map((row) => (
                    <tr key={row.segment}>
                      <th scope="row" style={{ fontWeight: "inherit", textAlign: "left" }}>
                        {SEGMENT_LABELS[row.segment]}
                      </th>
                      {row.cells.map((cell, i) => (
                        <td key={limbs.kinds[i]} className="num mono tiny">
                          {cell ? (
                            <>
                              {formatObservation(limbs.kinds[i]!, cell.value)}
                              <div className="muted">{formatDay(cell.day)}</div>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="limb-figures">
              {limbs.kinds.map((kind, i) => (
                <LimbFigure
                  key={kind}
                  title={MEASURES[kind].label}
                  cells={
                    Object.fromEntries(limbs.rows.map((row) => [row.segment, row.cells[i] ?? null])) as Parameters<
                      typeof LimbFigure
                    >[0]["cells"]
                  }
                  format={(value) => formatObservation(kind, value)}
                />
              ))}
            </div>
            <p className="tiny soft">
              Silhouette vue de face : ton bras gauche est à droite de l&apos;image. Aucune couleur ne juge une valeur.
            </p>
            <p className="tiny soft">
              Des estimations par impédance, membre par membre : elles servent à suivre une tendance sur le même appareil, pas à comparer un
              bras à l&apos;autre au gramme près. Une case vide n&apos;est pas déduite du reste.
            </p>
          </div>
        ) : (
          <p className="tiny soft">
            Répartition par membre (bras, jambes, tronc) : aucune valeur reçue. Une balance qui les exporte dans un fichier s&apos;importe
            par <Link href="/sante/mesures/import">l&apos;import de fichier</Link>, en disant pour chaque colonne de quel membre il
            s&apos;agit. Rien n&apos;est dessiné tant qu&apos;aucune valeur réelle n&apos;existe.
          </p>
        )}
      </section>

      <section className="panel stack" aria-labelledby="t-cardio">
        <h2 id="t-cardio" className="lbl">
          <span>Tension, oxygène et respiration</span>
        </h2>
        {pressures.length === 0 && cardioKinds.length === 0 ? (
          <Empty>Aucune prise de tension, saturation ou fréquence respiratoire reçue.</Empty>
        ) : (
          <>
            {pressures.length > 0 && (
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Prises de tension">
                <table className="table">
                  <caption className="sr">Prises de tension, de la plus récente à la plus ancienne</caption>
                  <thead>
                    <tr>
                      <th scope="col">Prise</th>
                      <th scope="col" className="num">
                        Systolique / diastolique
                      </th>
                      <th scope="col">Provenance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pressures.slice(0, 12).map((o) => (
                      <tr key={o.id}>
                        <td className="mono tiny">{WHEN.format(o.measuredAt)}</td>
                        <td className="num mono tiny">{formatObservation("blood_pressure", o.value)}</td>
                        <td className="tiny">{provenance(o)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {cardioKinds.length > 0 && (
              <div className="trend-grid-cards">
                {cardioKinds.map((kind) => (
                  <TrendChart
                    key={kind}
                    title={`${MEASURES[kind].label} (moyenne du jour)`}
                    kind="number"
                    unit={MEASURES[kind].unit}
                    points={dailyValues(kind, ofKind(kind))
                      .filter((p) => p.day >= chartFrom && p.day <= chartTo)
                      .map((p) => ({ day: p.day, value: p.value as number }))}
                    from={chartFrom}
                    to={chartTo}
                  />
                ))}
              </div>
            )}
            <p className="tiny soft">
              Les deux chiffres d&apos;une tension viennent de la même prise. Aucune interprétation : ce n&apos;est pas un avis médical.
            </p>
          </>
        )}
      </section>

      <section className="panel stack" aria-labelledby="t-nuits">
        <h2 id="t-nuits" className="lbl">
          <span>Nuits et air de la chambre</span>
          <b>{sleepEnvironment.enabled ? "activé" : "coupé"}</b>
        </h2>
        <p className="tiny soft">
          Pour chaque nuit dont Apple Santé donne le coucher et le réveil, ce que les capteurs de ta chambre ont relevé entre les deux. Des
          valeurs côte à côte, calculées ici à l&apos;ouverture de la page : elles ne disent pas qu&apos;une chose en cause une autre. Rien
          n&apos;apparaît dans la page Maison ni chez un proche.
        </p>
        {nightReport &&
          (nightReport.nights.length === 0 ? (
            <Empty>Aucune nuit de cette période n&apos;a à la fois ses heures et assez de relevés.</Empty>
          ) : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Nuits et relevés de la chambre">
              <table className="table">
                <caption className="sr">
                  Par nuit : durée de sommeil et relevés des capteurs de la chambre entre le coucher et le réveil
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Nuit</th>
                    <th scope="col" className="num">
                      Sommeil
                    </th>
                    {nightSensors.map((t) => (
                      <th key={t.entityId} scope="col" className="num">
                        {t.name} ({t.unit})
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {nightReport.nights.slice(0, 30).map((night) => (
                    <tr key={night.day}>
                      <td className="mono tiny">{formatDay(night.day)}</td>
                      <td className="num mono tiny">{formatHours(night.asleepHours)}</td>
                      {nightSensors.map((t) => {
                        const v = night.sensors[t.entityId];
                        return (
                          <td key={t.entityId} className="num mono tiny">
                            {v ? (
                              <>
                                {ONE.format(v.mean)}
                                <div className="muted">
                                  de {ONE.format(v.min)} à {ONE.format(v.max)} · {v.readings} relevés sur {v.expected}
                                </div>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        {nightReport && nightReport.nights.length > 0 && (
          <div className="stack" role="group" aria-labelledby="t-moities">
            <h3 id="t-moities" className="tiny soft">
              Deux moitiés de nuits, par capteur
            </h3>
            {halves.length === 0 ? (
              <p className="tiny soft">
                Pas encore assez de nuits pour les couper en deux : il en faut {MIN_NIGHTS_PER_HALF} de chaque côté pour un même capteur{" "}
                {periodPhrase}.
              </p>
            ) : (
              <>
                <ul className="list" style={{ gap: 6 }}>
                  {halves.map(({ sensor: t, split }) => (
                    <li key={t.entityId} className="row" style={{ alignItems: "baseline" }}>
                      <span>
                        {t.name} ({t.unit})
                      </span>
                      <span className="mono tiny">
                        moitié basse ({ONE.format(split.low.from)} à {ONE.format(split.low.to)}) : {formatHours(split.low.asleepHours)} sur{" "}
                        {split.low.nights} nuits
                        <span style={{ display: "block" }}>
                          moitié haute ({ONE.format(split.high.from)} à {ONE.format(split.high.to)}) : {formatHours(split.high.asleepHours)}{" "}
                          sur {split.high.nights} nuits
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="tiny soft">
                  La coupure vient de tes propres nuits, pas d&apos;un seuil. Un écart entre deux moitiés ne dit pas pourquoi : la saison,
                  le jour de la semaine ou une séance peuvent jouer autant que l&apos;air de la chambre.
                </p>
              </>
            )}
          </div>
        )}
        {nightReport && (
          <p className="tiny soft">
            {nightReport.nights.length} nuit{nightReport.nights.length > 1 ? "s" : ""} rapprochée{nightReport.nights.length > 1 ? "s" : ""}{" "}
            {periodPhrase}. Écartées : {nightReport.withoutWindow} sans heure de coucher ou de réveil (elles ne sont pas inventées),{" "}
            {nightReport.withoutReadings} sans assez de relevés (moins de la moitié de la nuit). La valeur principale est la moyenne de la
            nuit.
          </p>
        )}
        {trackedSensors.length === 0 ? (
          <Empty>
            Aucun capteur n&apos;a d&apos;historique. Choisis d&apos;abord ceux de ta chambre dans{" "}
            <Link href="/maison#ambiance">Maison</Link>.
          </Empty>
        ) : (
          <div className="cluster">
            <DialogButton label="Régler" hidden=" : nuits et air de la chambre" title="Nuits et air de la chambre">
              <SleepEnvironmentForm
                enabled={sleepEnvironment.enabled}
                selected={sleepEnvironment.entityIds}
                sensors={trackedSensors.map((t) => ({
                  entityId: t.entityId,
                  label: `${t.name} · ${AMBIENT_CLASSES[t.deviceClass]}${t.room ? ` · ${t.room}` : ""}`,
                }))}
              />
            </DialogButton>
          </div>
        )}
      </section>

      <section className="panel stack" aria-labelledby="t-seances">
        <h2 id="t-seances" className="lbl">
          <span>Séances et récupération</span>
          <b>{sessionDaysInPeriod}</b>
        </h2>
        <p className="tiny soft">
          {sessionDaysInPeriod} jour{sessionDaysInPeriod > 1 ? "s" : ""} avec une séance faite {periodPhrase} (séances reçues d&apos;Apple
          Santé ou saisies ; Strava n&apos;est jamais lu ici). Les lendemains de séance face aux autres jours.
        </p>
        {recovery.length === 0 ? (
          <Empty>
            Pas encore assez de jours : il en faut {MIN_DAYS_PER_GROUP} mesurés après une séance et {MIN_DAYS_PER_GROUP} sans, sur la
            période choisie.
          </Empty>
        ) : (
          <>
            <ul className="list" style={{ gap: 6 }}>
              {recovery.map((r) => (
                <li key={r.label} className="row" style={{ alignItems: "baseline" }}>
                  <span>{r.label}</span>
                  <span className="mono tiny">
                    après une séance : {r.format(r.split.afterSession.mean)} sur {r.split.afterSession.days} jours
                    <span style={{ display: "block" }}>
                      autres jours : {r.format(r.split.otherDays.mean)} sur {r.split.otherDays.days} jours
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="tiny soft">
              Deux moyennes, pas une explication : l&apos;heure de la séance, son intensité, la veille ou le jour de la semaine ne sont pas
              pris en compte.
            </p>
          </>
        )}
      </section>

      <section className="panel stack" aria-labelledby="t-observations">
        <h2 id="t-observations" className="lbl">
          <span>Observations à leur heure</span>
          <b>{observations.length}</b>
        </h2>
        {observations.length === 0 ? (
          <Empty>
            Aucune observation horodatée sur un an. Les pesées et les mesures d&apos;avant ce suivi restent dans les courbes du jour.
          </Empty>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Observations à leur heure">
            <table className="table">
              <caption className="sr">Les 60 dernières observations, avec leur provenance</caption>
              <thead>
                <tr>
                  <th scope="col">Heure</th>
                  <th scope="col">Mesure</th>
                  <th scope="col" className="num">
                    Valeur
                  </th>
                  <th scope="col">Provenance</th>
                  <th scope="col">
                    <span className="sr">Retirer</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {observations.slice(0, 60).map((o) => (
                  <tr key={o.id}>
                    <td className="mono tiny">{WHEN.format(o.measuredAt)}</td>
                    <td>
                      {MEASURES[o.kind].label} <span className="tiny soft">({NATURE_LABELS[o.nature]})</span>
                    </td>
                    <td className="num mono tiny">{formatObservation(o.kind, o.value)}</td>
                    <td className="tiny">{provenance(o)}</td>
                    <td>
                      <DeleteRecordButton
                        url={`/api/medical/observations/${o.id}`}
                        label={`l'observation « ${MEASURES[o.kind].label} » du ${WHEN.format(o.measuredAt)}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="tiny soft">Une observation retirée ne revient pas au prochain envoi d&apos;Apple Santé.</p>
      </section>

      {ignoredLast && (
        <section className="panel stack" aria-labelledby="t-envois">
          <h2 id="t-envois" className="lbl">
            <span>Non gardé au dernier envoi</span>
          </h2>
          <p className="tiny soft">
            Envoi d&apos;Apple Santé du {WHEN.format(ignoredLast.receivedAt)}. Seulement le nom de la mesure, la raison et un nombre ;
            aucune valeur n&apos;est gardée. Une mesure cochée dans Health Auto Export qui apparaît ici sous un nom inconnu est à signaler.
          </p>
          <ul className="list" style={{ gap: 6 }}>
            {ignoredLast.details.map((d) => (
              <li key={`${d.name}-${d.reason}`}>{describeIgnored(d)}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel stack" aria-labelledby="t-tuiles">
        <h2 id="t-tuiles" className="lbl">
          <span>Tuiles d&apos;Aujourd&apos;hui</span>
          <b>{todayTiles.length}</b>
        </h2>
        <p className="tiny soft">
          Les mesures montrées dans « Santé générale » sur <Link href="/">Aujourd&apos;hui</Link>, après reconfirmation. Six au plus : la
          grille est en 3 × 2.
        </p>
        <div className="cluster">
          {todayTiles.map((kind) => (
            <span key={kind} className="chip">
              {HEALTH_TILES.find((t) => t.kind === kind)?.label ?? kind}
            </span>
          ))}
          <DialogButton label="Choisir les tuiles" title="Tuiles d'Aujourd'hui">
            <TodayTilesForm
              options={HEALTH_TILES.map((t) => ({ kind: t.kind, label: t.label }))}
              selected={todayTiles}
              max={MAX_HEALTH_TILES}
            />
          </DialogButton>
        </div>
      </section>

      <div className="g">
        <Panel id="forme" title="Forme du jour" span={6}>
          <p>
            {readiness ? describeReadiness(readiness) : "Pas encore calculée aujourd'hui (elle l'est à la réception des mesures du matin)."}
          </p>
          <ul className="list" style={{ gap: 6, marginTop: 12 }}>
            {trend.map((t) => (
              <li key={t.label} className="row">
                <span>{t.label}</span>
                <span className="mono tiny">
                  7 j : {t.week === null ? "—" : t.format(t.week)} · 30 j : {t.month === null ? "—" : t.format(t.month)}
                </span>
              </li>
            ))}
          </ul>
          <p className="tiny soft" style={{ marginTop: 12 }}>
            Version allégée proposée après une nuit de moins de 6 h, une VFC sous 80 % de sa moyenne de 28 jours, ou un pouls au repos 5 bpm
            au-dessus. Ce n&apos;est pas un avis médical.
          </p>
        </Panel>

        <Panel
          id="poids"
          title="Poids"
          span={6}
          aside={
            <b>
              {weight.length} pesée{weight.length > 1 ? "s" : ""} sur un an
            </b>
          }
        >
          {weight.length === 0 ? (
            <Empty>Aucune pesée reçue.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {[...weight]
                .reverse()
                .slice(0, 12)
                .map((w) => (
                  <li key={w.day} className="row">
                    <span>{formatDay(w.day)}</span>
                    <span className="mono">{formatMetric("weight", w.value)}</span>
                  </li>
                ))}
            </ul>
          )}
        </Panel>

        <section className="panel s12" aria-labelledby="t-jours">
          <h2 id="t-jours" className="lbl">
            <span>30 derniers jours</span>
            <b>{days.length}</b>
          </h2>
          {days.length === 0 ? (
            <Empty>Aucune mesure reçue ces 30 derniers jours.</Empty>
          ) : (
            <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Mesures des 30 derniers jours">
              <table className="table">
                <caption className="sr">Mesures des 30 derniers jours</caption>
                <thead>
                  <tr>
                    <th scope="col">Jour</th>
                    <th scope="col" className="num">
                      Sommeil
                    </th>
                    <th scope="col" className="num">
                      Fréquence cardiaque
                    </th>
                    {SCALARS.map((s) => (
                      <th key={s.kind} scope="col" className="num">
                        {s.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {days.map((day) => {
                    const night = sleepByDay.get(day);
                    const heart = heartByDay.get(day);
                    return (
                      <tr key={day}>
                        <td className="mono tiny">{formatDay(day)}</td>
                        <td className="num mono tiny">
                          {night ? formatHours(night.asleepHours) : "—"}
                          {night?.deepHours ? <div className="muted">profond {formatHours(night.deepHours)}</div> : null}
                        </td>
                        <td className="num mono tiny">
                          {heart ? `${heart.min} – ${heart.max} bpm` : "—"}
                          {heart ? <div className="muted">moyenne {heart.avg}</div> : null}
                        </td>
                        {SCALARS.map((s) => {
                          const value = byKind.get(s.kind)!.get(day);
                          return (
                            <td key={s.kind} className="num mono tiny">
                              {value === undefined ? "—" : formatMetric(s.kind, value)}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
