import Link from "@/components/link";
import { Fragment } from "react";
import { formatDateTime, formatDay, formatTime } from "@/components/format";
import { AddMenu, DialogButton } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { BarChart } from "@/components/charts/bar-chart";
import { TrendChart } from "@/components/charts/trend-chart";
import { EmergencyContactsEditor, LabReportForm, ProfileForm } from "@/components/health/dossier-forms";
import {
  AppointmentForm,
  ConditionForm,
  DeleteRecordButton,
  PractitionerForm,
  TreatmentForm,
  VaccineForm,
} from "@/components/health/forms";
import { ObservationForm } from "@/components/health/observation-form";
import { HealthLocked } from "@/components/health/lock";
import { HabitChecklist } from "@/components/journal/journal-forms";
import { describeFrequency, describeStreak } from "@/domains/journal/format";
import { habitBoard } from "@/domains/journal/habits";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { addDays, localDate, localTime, startOfWeek } from "@/lib/time";
import { BLOOD_TYPES, getHealthProfile, listLabReports } from "@/domains/health/dossier";
import { choosablePeople, emergencySuggestions, listEmergencyContacts } from "@/domains/health/emergency";
import { formatDose, formatSchedule } from "@/domains/health/format";
import { LAB_FLAG_LABELS, labFlag } from "@/domains/health/lab-format";
import { readMetric, readSleepHours } from "@/domains/health/metrics";
import { HealthGrid, type HealthView } from "@/components/today/health-grid";
import { healthFrom, healthTiles } from "@/lib/health-tiles";
import { listAppointments, listPractitioners, listVaccines } from "@/domains/health/records";
import { listTreatments } from "@/domains/health/treatments";
import { formatDuration, sportLabel } from "@/domains/sport/format";
import { listWorkouts } from "@/domains/sport/workouts";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Santé" };

const ORGAN_DONOR = { yes: "oui", no: "non", unknown: "pas indiqué" } as const;
const WEEKS = 12;

/**
 * Santé, tableau de bord : la fiche de base, les vaccins, ce qui vient
 * (rendez-vous, traitements), la dernière prise de sang, le sport et les
 * mesures. Le détail est dans le dossier médical ; le génome à part. Zone
 * protégée comme tout le module (ADR 0024).
 */
export default async function HealthDashboardPage() {
  const session = await requireOwnerPage();
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return <HealthLocked title="Santé" what="la santé (fiche, vaccins, traitements, mesures)" />;
  }
  const pool = getPool();
  const keyring = getKeyring();
  const today = localDate();
  await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "tableau-de-bord" } });
  const firstWeek = addDays(startOfWeek(today), -7 * (WEEKS - 1));
  const [profile, emergency, people, vaccines, appointments, practitioners, treatments, labs, workouts, sleep, weight, habits] =
    await Promise.all([
      getHealthProfile(pool, keyring),
      listEmergencyContacts(pool, keyring),
      choosablePeople(pool),
      listVaccines(pool, keyring),
      listAppointments(pool, keyring),
      listPractitioners(pool, keyring),
      listTreatments(pool, keyring),
      listLabReports(pool, keyring),
      listWorkouts(pool, { from: firstWeek, to: today, status: "done", limit: 500 }),
      readMetric(pool, keyring, "sleep", addDays(today, -29), today),
      readMetric(pool, keyring, "weight", addDays(today, -364), today),
      // Les habitudes vivent dans le Journal ; la santé les montre aussi (demande d'Alex du 17/12).
      habitBoard(pool, today),
    ]);
  const closesAt = new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000);
  const practitionerOptions = practitioners.map((p) => ({ id: p.personId, label: p.name }));
  // Maquette validée le 24/12 : les six mesures et leur courbe ouvrent la page (les mêmes tuiles qu'Aujourd'hui).
  // La page entière est déjà derrière la reconfirmation : rien de neuf ne part hors de la zone.
  const from = healthFrom(today);
  const [vo2max, sleepHours, restingHr, hrv, steps, weightSeries] = await Promise.all([
    readMetric(pool, keyring, "vo2max", from, today),
    readSleepHours(pool, keyring, from, today),
    readMetric(pool, keyring, "resting_hr", from, today),
    readMetric(pool, keyring, "hrv", from, today),
    readMetric(pool, keyring, "steps", from, today),
    readMetric(pool, keyring, "weight", from, today),
  ]);
  const series = { vo2max, sleep: sleepHours, resting_hr: restingHr, hrv, steps, weight: weightSeries };
  const measures: HealthView = {
    state: "open",
    closesAt: closesAt.toISOString(),
    tiles: {
      semaine: healthTiles(series, today, "semaine"),
      mois: healthTiles(series, today, "mois"),
      annee: healthTiles(series, today, "annee"),
    },
  };
  const upcoming = appointments.filter((a) => localDate(a.startsAt) >= today).reverse();
  const active = treatments.filter((t) => t.active);
  const dueSoon = vaccines.filter((v) => v.nextDueOn && v.nextDueOn <= addDays(today, 90));
  const doctor = practitioners.find((p) => p.personId === profile.doctorId) ?? null;
  const lastLab = labs[0] ?? null;
  const outOfRange = lastLab ? lastLab.values.filter((v) => labFlag(v) === "low" || labFlag(v) === "high") : [];
  const month = workouts.filter((w) => localDate(w.startedAt) > addDays(today, -30));
  const weeks = Array.from({ length: WEEKS }, (_, i) => addDays(firstWeek, 7 * i));
  const minutesByWeek = weeks.map((week) => ({
    label: new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "numeric", timeZone: "UTC" }).format(new Date(`${week}T12:00:00Z`)),
    longLabel: `semaine du ${formatDay(week)}`,
    value: Math.round(
      workouts.filter((w) => startOfWeek(localDate(w.startedAt)) === week).reduce((n, w) => n + (w.durationSeconds ?? 0), 0) / 60,
    ),
  }));
  const facts: [string, string][] = [
    ["Groupe sanguin", profile.bloodType ?? "—"],
    ["Allergies", profile.allergies ?? "—"],
    ["Médecin traitant", doctor?.name ?? "—"],
    [
      "Contacts d'urgence",
      emergency.length
        ? emergency
            .filter((c) => !c.duplicateOf)
            .map((c) => `${c.position}. ${c.name}${c.relationLabel ? ` (${c.relationLabel})` : ""} — ${c.phone ?? "pas de numéro"}`)
            .join("\n")
        : (profile.emergencyContacts ?? "—"),
    ],
    ["Mutuelle", profile.insurer ?? "—"],
    ["Don d'organes", ORGAN_DONOR[profile.organDonor]],
    ["Taille", profile.heightCm ? `${profile.heightCm} cm` : "—"],
  ];

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Santé</h1>
          <p className="page-intro">
            Zone ouverte jusqu&apos;à <span className="mono">{formatTime(closesAt)}</span>. L&apos;essentiel d&apos;un coup d&apos;œil ; le
            détail est dans le <Link href="/sante/dossier">dossier médical</Link>. Rien ne part chez Claude ni dans une notification.
          </p>
        </div>
        <div className="cluster">
          <Link className="lnk" href="/courses">
            Liste de courses →
          </Link>
          <Link className="lnk" href="/documents?categorie=sante">
            Documents médicaux →
          </Link>
          <AddMenu
            entries={[
              {
                id: "mesure",
                label: "Une mesure",
                title: "Ajouter une mesure",
                content: <ObservationForm today={today} now={localTime(new Date()).slice(0, 5)} />,
              },
              {
                id: "rendez-vous",
                label: "Un rendez-vous",
                title: "Ajouter un rendez-vous",
                content: <AppointmentForm practitioners={practitionerOptions} today={today} />,
              },
              { id: "vaccin", label: "Un vaccin", title: "Ajouter un vaccin", content: <VaccineForm /> },
              {
                id: "traitement",
                label: "Un complément ou un médicament",
                title: "Ajouter un traitement",
                wide: true,
                content: <TreatmentForm today={today} />,
              },
              {
                id: "prise-de-sang",
                label: "Une prise de sang",
                title: "Ajouter une prise de sang",
                wide: true,
                content: <LabReportForm practitioners={practitionerOptions} today={today} />,
              },
              { id: "soignant", label: "Un soignant", title: "Ajouter un soignant", content: <PractitionerForm /> },
              { id: "probleme", label: "Un problème de santé", title: "Ajouter un problème de santé", content: <ConditionForm /> },
              { id: "import", label: "Importer des mesures (fichier)", href: "/sante/mesures/import" },
            ]}
          />
        </div>
      </div>

      <div className="g">
        <Panel id="mesures-semaine" title="Mesures de la semaine" span={12} aside={<Link href="/sante/mesures">Toutes les mesures</Link>}>
          <HealthGrid health={measures} period="semaine" />
        </Panel>
        <Panel id="fiche" title="Fiche" span={6}>
          <dl className="facts">
            {facts.map(([label, text]) => (
              <Fragment key={label}>
                <dt>{label}</dt>
                <dd style={{ whiteSpace: "pre-wrap" }}>{text}</dd>
              </Fragment>
            ))}
          </dl>
          <div className="cluster" style={{ marginTop: 12 }}>
            <DialogButton label="Modifier la fiche" title="Modifier la fiche" wide>
              <ProfileForm profile={profile} practitioners={practitionerOptions} bloodTypes={BLOOD_TYPES} />
            </DialogButton>
          </div>
        </Panel>

        <Panel id="vaccins" title="Vaccins" aside={<b>{vaccines.length}</b>} span={6}>
          {dueSoon.length > 0 && (
            <p className="alert" data-tone="warning">
              Rappel à prévoir : {dueSoon.map((v) => `${v.name} (${formatDay(v.nextDueOn!)})`).join(", ")}.
            </p>
          )}
          {vaccines.length === 0 ? (
            <Empty>Aucun vaccin noté.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {vaccines.map((v) => (
                <li key={v.id} className="row" style={{ alignItems: "center" }}>
                  <span>
                    <b>{v.name}</b>
                    <span className="tiny soft">
                      {" "}
                      · le {formatDay(v.givenOn)}
                      {v.nextDueOn && ` · rappel ${formatDay(v.nextDueOn)}`}
                    </span>
                  </span>
                  <DialogButton label="Modifier" hidden={` : ${v.name}`} title={`Vaccin : ${v.name}`}>
                    <div className="stack">
                      <VaccineForm vaccine={v} />
                      <DeleteRecordButton url={`/api/medical/vaccines/${v.id}`} label={`« ${v.name} »`} />
                    </div>
                  </DialogButton>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="urgence" title="Contacts d'urgence" aside={<b>{emergency.length}</b>} span={12}>
          <p className="tiny muted">
            Dans l&apos;ordre où les appeler. Reliés à leurs fiches de Contacts, qui n&apos;en montrent rien : le lien et le numéro choisi
            restent ici, chiffrés.
          </p>
          <EmergencyContactsEditor
            contacts={emergency}
            people={people}
            freeText={profile.emergencyContacts}
            suggestions={emergencySuggestions(profile.emergencyContacts, people, emergency)}
          />
        </Panel>

        <Panel id="a-venir" title="À venir" span={6}>
          <h3 className="tiny muted">Rendez-vous</h3>
          {upcoming.length === 0 ? (
            <p className="tiny soft">Aucun rendez-vous prévu.</p>
          ) : (
            <ul className="list" style={{ gap: 4 }}>
              {upcoming.slice(0, 4).map((a) => (
                <li key={a.id}>
                  <span className="mono">{formatDateTime(a.startsAt)}</span>
                  {a.practitioner && <span> · {a.practitioner.name}</span>}
                  {a.reason && <span className="soft"> · {a.reason}</span>}
                </li>
              ))}
            </ul>
          )}
          <h3 className="tiny muted" style={{ marginTop: 12 }}>
            Traitements en cours
          </h3>
          {active.length === 0 ? (
            <p className="tiny soft">Aucun.</p>
          ) : (
            <ul className="list" style={{ gap: 4 }}>
              {active.map((t) => (
                <li key={t.id}>
                  <b>{t.name}</b>
                  <span className="tiny soft">
                    {" "}
                    · {formatDose(t.dose, t.unit)} · {formatSchedule(t.times, t.weekdays)}
                    {t.lowStock && " · stock bas"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="cluster">
            <Link className="lnk" href="/sante/prises">
              Prises du jour →
            </Link>
            <Link className="lnk" href="/sante/dossier#rendez-vous">
              Consultations →
            </Link>
          </div>
        </Panel>

        <Panel id="analyses" title="Dernière prise de sang" span={6}>
          {!lastLab ? (
            <Empty>
              Aucune prise de sang. <Link href="/sante/dossier#prises-de-sang">En ajouter une</Link> : coller le compte rendu suffit.
            </Empty>
          ) : (
            <>
              <p>
                <b>{formatDay(lastLab.takenOn)}</b>
                <span className="tiny soft">
                  {" "}
                  · {lastLab.values.length} valeur{lastLab.values.length > 1 ? "s" : ""}
                  {lastLab.lab && ` · ${lastLab.lab}`}
                </span>
              </p>
              {outOfRange.length === 0 ? (
                <p className="tiny soft">Toutes les valeurs dont la norme est connue sont dans la norme.</p>
              ) : (
                <ul className="list" style={{ gap: 4 }}>
                  {outOfRange.map((v, i) => (
                    <li key={i} className="row">
                      <span>{v.analyte}</span>
                      <span className="mono tiny" data-tone="warning">
                        {new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 3 }).format(v.value)}
                        {v.unit && ` ${v.unit}`} · {LAB_FLAG_LABELS[labFlag(v)!]}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Link className="lnk" href="/sante/dossier#prises-de-sang">
                Toutes les prises de sang et leurs courbes →
              </Link>
            </>
          )}
        </Panel>

        <Panel id="sport" title="Sport" span={6}>
          <p>
            <b>{month.length}</b> séance{month.length > 1 ? "s" : ""} sur 30 jours
            <span className="tiny soft"> · {formatDuration(month.reduce((n, w) => n + (w.durationSeconds ?? 0), 0))}</span>
          </p>
          {workouts[0] && (
            <p className="tiny soft">
              Dernière : {sportLabel(workouts[0].sport)} le {formatDay(localDate(workouts[0].startedAt))}
              {workouts[0].durationSeconds ? ` · ${formatDuration(workouts[0].durationSeconds)}` : ""}
            </p>
          )}
          <BarChart
            title={`Minutes de sport par semaine (${WEEKS} semaines)`}
            bars={minutesByWeek}
            format={(v) => `${v} min`}
            unitLabel="Minutes"
          />
          <Link className="lnk" href="/sport">
            Ouvrir le sport →
          </Link>
        </Panel>

        <Panel id="habitudes" title="Habitudes du jour" span={6} aside={<Link href="/journal/habitudes">Gérer</Link>}>
          {habits.filter((h) => h.scheduled).length === 0 ? (
            <Empty>Aucune habitude prévue aujourd&apos;hui.</Empty>
          ) : (
            <HabitChecklist
              compact
              day={today}
              habits={habits
                .filter((h) => h.scheduled)
                .map((h) => ({
                  id: h.habit.id,
                  name: h.habit.name,
                  state: h.state,
                  automatic: h.automatic,
                  scheduled: h.scheduled,
                  planned: h.planned,
                  measure: h.habit.measure && h.measured ? { kind: h.habit.measure, ...h.measured } : null,
                  detail: [describeFrequency(h.habit), h.streak.value ? `série de ${describeStreak(h.streak)}` : ""]
                    .filter(Boolean)
                    .join(" · "),
                }))}
            />
          )}
        </Panel>

        <Panel id="mesures" title="Mesures" span={6}>
          <div className="stack">
            <TrendChart
              title="Sommeil (30 jours)"
              kind="sleep_hours"
              points={sleep.map((p) => ({ day: p.day, value: p.value.asleepHours }))}
              from={addDays(today, -29)}
              to={today}
            />
            <TrendChart title="Poids, sur un an" kind="weight" points={weight} from={addDays(today, -364)} to={today} maxGap={45} />
          </div>
          <Link className="lnk" href="/sante/mesures">
            Toutes les mesures →
          </Link>
        </Panel>
      </div>
    </div>
  );
}
