import Link from "next/link";
import { formatDateTime, formatDay, formatTime } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import {
  AppointmentForm,
  AppointmentNotesForm,
  ConditionForm,
  DeleteRecordButton,
  PractitionerForm,
  RestockForm,
  TreatmentForm,
  VaccineForm,
} from "@/components/health/forms";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { localDate } from "@/lib/time";
import { formatDose, formatSchedule, TREATMENT_KINDS, UNITS } from "@/domains/health/format";
import { listIntakeHistory } from "@/domains/health/intakes";
import { listAppointments, listConditions, listPractitioners, listVaccines } from "@/domains/health/records";
import { listTreatments } from "@/domains/health/treatments";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Santé" };

/**
 * Dossier de santé (ADR 0024). Zone protégée : il faut une connexion de
 * moins de 10 minutes (Face ID) pour le lire ; chaque ouverture est notée au
 * journal d'audit, sans contenu. Les prises du jour, elles, se confirment
 * sans reconfirmer (/sante/prises), sans montrer de nom.
 */
export default async function HealthPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return (
      <div className="stack">
        <div>
          <h1 className="page-title">Santé</h1>
          <p className="page-intro">
            Zone protégée : traitements, problèmes de santé, rendez-vous et vaccins ne s&apos;affichent qu&apos;après une confirmation de
            moins de 10 minutes. Tout y est chiffré dans la base.
          </p>
        </div>
        <section className="panel" aria-labelledby="zone-protegee">
          <h2 id="zone-protegee" className="lbl">
            <span>◢ Reconfirmer ton identité</span>
          </h2>
          <ReconfirmIdentity />
          <p className="tiny muted" style={{ marginTop: 12 }}>
            Sans reconfirmer : <Link href="/sante/prises">confirmer les prises du jour</Link> (sans les noms) ou ouvrir la{" "}
            <Link href="/courses">liste de courses</Link>.
          </p>
        </section>
      </div>
    );
  }

  await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "dossier" } });
  const keyring = getKeyring();
  const [treatments, conditions, vaccines, appointments, practitioners, history] = await Promise.all([
    listTreatments(pool, keyring, { includeInactive: true }),
    listConditions(pool, keyring),
    listVaccines(pool, keyring),
    listAppointments(pool, keyring),
    listPractitioners(pool, keyring),
    listIntakeHistory(pool, keyring, 14),
  ]);
  const closesAt = new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000);
  const upcoming = appointments.filter((a) => localDate(a.startsAt) >= today).reverse();
  const past = appointments.filter((a) => localDate(a.startsAt) < today);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Santé</h1>
          <p className="page-intro">
            Zone ouverte jusqu&apos;à <span className="mono">{formatTime(closesAt)}</span>. Rien de ce dossier ne part chez Claude ni dans
            une notification.
          </p>
        </div>
        <div className="cluster">
          <Link className="lnk" href="/sante/prises">
            Prises du jour →
          </Link>
          <Link className="lnk" href="/sante/mesures">
            Mesures →
          </Link>
          <Link className="lnk" href="/courses">
            Liste de courses →
          </Link>
          <Link className="lnk" href="/documents?categorie=sante">
            Documents médicaux →
          </Link>
        </div>
      </div>

      <div className="g">
        <Panel id="traitements" title="Compléments et médicaments" aside={<b>{treatments.filter((t) => t.active).length}</b>} span={12}>
          {treatments.length === 0 ? (
            <Empty>Aucun traitement : ajoute ton premier complément ou médicament ci-dessous.</Empty>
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
                  <details>
                    <summary className="tiny" style={{ cursor: "pointer" }}>
                      Modifier, stock, arrêter<span className="sr"> : {t.name}</span>
                    </summary>
                    <div className="stack" style={{ marginTop: 8 }}>
                      <RestockForm id={t.id} unitLabel={UNITS[t.unit][1]} />
                      <TreatmentForm treatment={{ ...t }} today={today} />
                      <DeleteRecordButton url={`/api/medical/treatments/${t.id}`} label={`« ${t.name} »`} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <hr className="divider" />
          <details>
            <summary className="lbl" style={{ cursor: "pointer" }}>
              <span>◢ Ajouter un traitement</span>
            </summary>
            <div style={{ marginTop: 12 }}>
              <TreatmentForm today={today} />
            </div>
          </details>
        </Panel>

        <Panel id="rendez-vous" title="Rendez-vous médicaux" aside={<b>{upcoming.length}</b>} span={6}>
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
            <details style={{ marginTop: 8 }}>
              <summary className="tiny" style={{ cursor: "pointer" }}>
                Rendez-vous passés ({past.length})
              </summary>
              <ul className="list" style={{ gap: 10, marginTop: 8 }}>
                {past.map((a) => (
                  <li key={a.id} className="stack" style={{ gap: 4 }}>
                    <span>
                      <span className="mono">{formatDay(localDate(a.startsAt))}</span>
                      {a.practitioner && <span> · {a.practitioner.name}</span>}
                    </span>
                    <AppointmentNotesForm id={a.id} reason={a.reason} notes={a.notes} />
                  </li>
                ))}
              </ul>
            </details>
          )}
          <hr className="divider" />
          <AppointmentForm practitioners={practitioners.map((p) => ({ id: p.personId, label: p.name }))} today={today} />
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
          <hr className="divider" />
          <PractitionerForm />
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
                  <details>
                    <summary className="tiny" style={{ cursor: "pointer" }}>
                      Modifier<span className="sr"> : {c.title}</span>
                    </summary>
                    <div className="stack" style={{ marginTop: 8 }}>
                      <ConditionForm condition={c} />
                      <DeleteRecordButton url={`/api/medical/conditions/${c.id}`} label={`« ${c.title} »`} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <hr className="divider" />
          <ConditionForm />
        </Panel>

        <Panel id="vaccins" title="Vaccins" aside={<b>{vaccines.length}</b>} span={6}>
          {vaccines.length === 0 ? (
            <Empty>Aucun vaccin noté.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {vaccines.map((v) => (
                <li key={v.id} className="stack" style={{ gap: 4 }}>
                  <span>
                    <b>{v.name}</b>
                    <span className="tiny soft">
                      {" "}
                      · le {formatDay(v.givenOn)}
                      {v.nextDueOn && ` · rappel ${formatDay(v.nextDueOn)}`}
                    </span>
                  </span>
                  <details>
                    <summary className="tiny" style={{ cursor: "pointer" }}>
                      Modifier<span className="sr"> : {v.name}</span>
                    </summary>
                    <div className="stack" style={{ marginTop: 8 }}>
                      <VaccineForm vaccine={v} />
                      <DeleteRecordButton url={`/api/medical/vaccines/${v.id}`} label={`« ${v.name} »`} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <hr className="divider" />
          <VaccineForm />
        </Panel>

        <Panel id="historique" title="Prises des 14 derniers jours" aside={<b>{history.length}</b>} span={12}>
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
