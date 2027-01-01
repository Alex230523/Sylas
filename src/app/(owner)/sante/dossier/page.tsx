import Link from "@/components/link";
import { formatDateTime, formatDay, formatTime } from "@/components/format";
import { AddMenu, DialogButton } from "@/components/add-menu";
import { Empty, Panel, LinkButton } from "@/components/hud";
import { TrendChart } from "@/components/charts/trend-chart";
import { LabReportForm } from "@/components/health/dossier-forms";
import { HealthLocked } from "@/components/health/lock";
import {
  AppointmentForm,
  AppointmentNotesForm,
  ConditionForm,
  DeleteRecordButton,
  PractitionerForm,
  RestockForm,
  TreatmentForm,
} from "@/components/health/forms";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { localDate } from "@/lib/time";
import { formatDose, formatSchedule, TREATMENT_KINDS, UNITS } from "@/domains/health/format";
import { listIntakeHistory } from "@/domains/health/intakes";
import { listLabReports } from "@/domains/health/dossier";
import { LAB_FLAG_LABELS, labFlag, labSeries } from "@/domains/health/lab-format";
import { listAppointments, listConditions, listPractitioners } from "@/domains/health/records";
import { listTreatments } from "@/domains/health/treatments";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Dossier médical" };

/**
 * Dossier médical (ADR 0024) : consultations, prises de sang et leur
 * historique, problèmes de santé, soignants, traitements. Zone protégée : il faut une connexion de
 * moins de 30 minutes (Face ID) pour le lire ; chaque ouverture est notée au
 * journal d'audit, sans contenu. Les prises du jour, elles, se confirment
 * sans reconfirmer (/sante/prises), sans montrer de nom.
 */
export default async function MedicalRecordPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return <HealthLocked title="Dossier médical" what="le dossier médical (consultations, prises de sang, traitements)" />;
  }

  await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "dossier" } });
  const keyring = getKeyring();
  const [treatments, conditions, labs, appointments, practitioners, history] = await Promise.all([
    listTreatments(pool, keyring, { includeInactive: true }),
    listConditions(pool, keyring),
    listLabReports(pool, keyring),
    listAppointments(pool, keyring),
    listPractitioners(pool, keyring),
    listIntakeHistory(pool, keyring, 14),
  ]);
  const closesAt = new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000);
  const upcoming = appointments.filter((a) => localDate(a.startsAt) >= today).reverse();
  const past = appointments.filter((a) => localDate(a.startsAt) < today);
  const series = labSeries(labs).filter((s) => s.points.length > 1);
  const practitionerOptions = practitioners.map((p) => ({ id: p.personId, label: p.name }));

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Dossier médical</h1>
          <p className="page-intro">
            Zone ouverte jusqu&apos;à <span className="mono">{formatTime(closesAt)}</span>. Rien de ce dossier ne part chez Claude ni dans
            une notification.
          </p>
        </div>
        <div className="cluster">
          <LinkButton href="/courses">Liste de courses</LinkButton>
          <LinkButton href="/documents?categorie=sante">Documents médicaux</LinkButton>
          <AddMenu
            entries={[
              {
                id: "traitement",
                label: "Un complément ou un médicament",
                title: "Ajouter un traitement",
                wide: true,
                content: <TreatmentForm today={today} />,
              },
              {
                id: "rendez-vous",
                label: "Un rendez-vous",
                title: "Ajouter un rendez-vous",
                content: <AppointmentForm practitioners={practitionerOptions} today={today} />,
              },
              { id: "soignant", label: "Un soignant", title: "Ajouter un soignant", content: <PractitionerForm /> },
              {
                id: "prise-de-sang",
                label: "Une prise de sang",
                title: "Ajouter une prise de sang",
                wide: true,
                content: <LabReportForm practitioners={practitionerOptions} today={today} />,
              },
              { id: "probleme", label: "Un problème de santé", title: "Ajouter un problème de santé", content: <ConditionForm /> },
            ]}
          />
        </div>
      </div>

      <div className="g">
        <Panel id="traitements" title="Compléments et médicaments" aside={<b>{treatments.filter((t) => t.active).length}</b>} span={12}>
          {treatments.length === 0 ? (
            <Empty>Aucun traitement : ajoute ton premier complément ou médicament avec le bouton « Ajouter ».</Empty>
          ) : (
            <ul className="list">
              {treatments.map((t) => (
                <li key={t.id} className="stack" style={{ gap: 6 }}>
                  <div className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                    <span>
                      <b>{t.name}</b>
                      <span className="tiny soft">
                        {" "}
                        · {TREATMENT_KINDS[t.kind]} · {formatDose(t.dose, t.unit)} · {formatSchedule(t.times, t.weekdays)}
                        {!t.active && " · arrêté"}
                        {t.discreet && " · discret"}
                      </span>
                    </span>
                    <span className="cluster">
                      {t.stock !== null && (
                        <span className="due mono tiny" data-tone={t.lowStock ? "late" : "later"}>
                          Stock {new Intl.NumberFormat("fr-BE").format(t.stock)}
                          {t.daysLeft !== null && ` · ~${t.daysLeft} j`}
                        </span>
                      )}
                    </span>
                  </div>
                  {t.details && (
                    <p className="tiny soft" style={{ whiteSpace: "pre-wrap" }}>
                      {t.details}
                    </p>
                  )}
                  <div className="cluster">
                    <DialogButton label="Modifier, stock, arrêter" hidden={` : ${t.name}`} title={t.name} wide>
                      <div className="stack">
                        <RestockForm id={t.id} unitLabel={UNITS[t.unit][1]} />
                        <TreatmentForm treatment={{ ...t }} today={today} />
                        <DeleteRecordButton url={`/api/medical/treatments/${t.id}`} label={`« ${t.name} »`} />
                      </div>
                    </DialogButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="rendez-vous" title="Consultations et rendez-vous" aside={<b>{upcoming.length}</b>} span={6}>
          {upcoming.length === 0 && past.length === 0 && <Empty>Aucun rendez-vous.</Empty>}
          {upcoming.length > 0 && (
            <ul className="list" style={{ gap: 6 }}>
              {upcoming.map((a) => (
                <li key={a.id} className="row">
                  <span>
                    <span className="mono">{formatDateTime(a.startsAt)}</span>
                    {a.practitioner && <span> · {a.practitioner.name}</span>}
                    {a.reason && <span className="soft"> · {a.reason}</span>}
                    {a.eventId && (
                      <>
                        {" · "}
                        <Link href={`/agenda/evenements/${a.eventId}`}>dans l&apos;agenda</Link>
                      </>
                    )}
                  </span>
                  <DeleteRecordButton url={`/api/medical/appointments/${a.id}`} label="ce rendez-vous" />
                </li>
              ))}
            </ul>
          )}
          {past.length > 0 && (
            <details style={{ marginTop: 8 }} open={past.length <= 5}>
              <summary className="tiny" style={{ cursor: "pointer" }}>
                Historique des consultations ({past.length})
              </summary>
              <ul className="list" style={{ gap: 10, marginTop: 8 }}>
                {past.map((a) => (
                  <li key={a.id} className="stack" style={{ gap: 4 }}>
                    <div className="row" style={{ alignItems: "center" }}>
                      <span>
                        <span className="mono">{formatDay(localDate(a.startsAt))}</span>
                        {a.practitioner && <span> · {a.practitioner.name}</span>}
                        {a.reason && <span className="soft"> · {a.reason}</span>}
                      </span>
                      <DialogButton
                        label={a.notes ? "Modifier les notes" : "Noter"}
                        hidden={` : consultation du ${formatDay(localDate(a.startsAt))}`}
                        title={`Consultation du ${formatDay(localDate(a.startsAt))}`}
                      >
                        <AppointmentNotesForm id={a.id} reason={a.reason} notes={a.notes} />
                      </DialogButton>
                    </div>
                    {a.notes && (
                      <p className="tiny soft" style={{ whiteSpace: "pre-wrap" }}>
                        {a.notes}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Panel>

        <Panel id="soignants" title="Soignants" aside={<b>{practitioners.length}</b>} span={6}>
          {practitioners.length === 0 ? (
            <Empty>Aucun soignant : choisis-les parmi tes contacts.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {practitioners.map((p) => (
                <li key={p.personId} className="row">
                  <span>
                    <Link href={`/contacts/${p.personId}`}>{p.name}</Link>
                    {p.specialty && <span className="soft"> · {p.specialty}</span>}
                  </span>
                  <DeleteRecordButton url={`/api/medical/practitioners/${p.personId}`} label={`${p.name} des soignants`} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="prises-de-sang" title="Prises de sang" aside={<b>{labs.length}</b>} span={12}>
          {series.length > 0 && (
            <div className="trend-grid-cards">
              {series.slice(0, 12).map((s) => (
                <TrendChart
                  key={s.key}
                  title={s.analyte}
                  kind="number"
                  unit={s.unit}
                  band={[s.low, s.high]}
                  points={s.points}
                  from={s.points[0]!.day}
                  to={s.points.at(-1)!.day}
                  maxGap={100_000}
                />
              ))}
            </div>
          )}
          {labs.length === 0 ? (
            <Empty>Aucune prise de sang : bouton « Ajouter », puis colle le compte rendu, SYLAS remplit le tableau.</Empty>
          ) : (
            <ul className="list" style={{ gap: 12, marginTop: series.length ? 16 : 0 }}>
              {labs.map((r) => (
                <li key={r.id} className="stack" style={{ gap: 6 }}>
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <span>
                      <b>{formatDay(r.takenOn)}</b>
                      <span className="tiny soft">
                        {r.lab && ` · ${r.lab}`}
                        {r.practitionerName && ` · demandée par ${r.practitionerName}`}
                        {` · ${r.values.length} valeur${r.values.length > 1 ? "s" : ""}`}
                      </span>
                    </span>
                    <DeleteRecordButton url={`/api/medical/lab-reports/${r.id}`} label={`la prise de sang du ${formatDay(r.takenOn)}`} />
                  </div>
                  <details open={r.id === labs[0]!.id}>
                    <summary className="tiny" style={{ cursor: "pointer" }}>
                      Valeurs<span className="sr"> du {formatDay(r.takenOn)}</span>
                    </summary>
                    <div
                      className="table-wrap"
                      tabIndex={0}
                      role="group"
                      aria-label={`Tableau : Prise de sang du ${formatDay(r.takenOn)}`}
                      style={{ marginTop: 6 }}
                    >
                      <table className="table">
                        <caption className="sr">Prise de sang du {formatDay(r.takenOn)}</caption>
                        <thead>
                          <tr>
                            <th scope="col">Analyse</th>
                            <th scope="col" className="num">
                              Valeur
                            </th>
                            <th scope="col">Norme</th>
                            <th scope="col">Repère</th>
                          </tr>
                        </thead>
                        <tbody>
                          {r.values.map((v, i) => {
                            const flag = labFlag(v);
                            return (
                              <tr key={i} data-flag={flag ?? undefined}>
                                <td>{v.analyte}</td>
                                <td className="num mono">
                                  {new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 3 }).format(v.value)}
                                  {v.unit && ` ${v.unit}`}
                                </td>
                                <td className="tiny soft">
                                  {v.low !== null && v.high !== null
                                    ? `${v.low} – ${v.high}`
                                    : v.low !== null
                                      ? `> ${v.low}`
                                      : v.high !== null
                                        ? `< ${v.high}`
                                        : "—"}
                                </td>
                                <td className="tiny">{flag ? LAB_FLAG_LABELS[flag] : "—"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {r.notes && (
                      <p className="tiny soft" style={{ whiteSpace: "pre-wrap" }}>
                        {r.notes}
                      </p>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="problemes" title="Problèmes de santé" aside={<b>{conditions.filter((c) => c.status === "active").length}</b>} span={6}>
          {conditions.length === 0 ? (
            <Empty>Rien de noté.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {conditions.map((c) => (
                <li key={c.id} className="stack" style={{ gap: 4 }}>
                  <span>
                    <b>{c.title}</b>
                    <span className="tiny soft">
                      {" "}
                      · {c.status === "active" ? "en cours" : "résolu"}
                      {c.startedOn && ` · depuis le ${formatDay(c.startedOn)}`}
                      {c.endedOn && ` · jusqu'au ${formatDay(c.endedOn)}`}
                    </span>
                  </span>
                  <div className="cluster">
                    <DialogButton label="Modifier" hidden={` : ${c.title}`} title={c.title}>
                      <div className="stack">
                        <ConditionForm condition={c} />
                        <DeleteRecordButton url={`/api/medical/conditions/${c.id}`} label={`« ${c.title} »`} />
                      </div>
                    </DialogButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="historique" title="Prises des 14 derniers jours" aside={<b>{history.length}</b>} span={6}>
          {history.length === 0 ? (
            <Empty>Aucune prise notée.</Empty>
          ) : (
            <ul className="list" style={{ gap: 4 }}>
              {history.slice(0, 60).map((h) => (
                <li key={`${h.treatmentId}-${h.at.toISOString()}`} className="row">
                  <span>
                    {h.name} <span className="tiny muted">· {h.status === "taken" ? "pris" : "sauté"}</span>
                  </span>
                  <span className="mono tiny muted">{formatDateTime(h.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
