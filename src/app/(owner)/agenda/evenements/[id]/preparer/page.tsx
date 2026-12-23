import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectiveForm } from "@/components/calendar/objective-form";
import { factDate } from "@/components/crm/person-activity";
import styles from "@/components/crm/relations.module.css";
import { formatDateTime, formatDay, formatDayLong } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { prepareMeeting, type Commitment, type PreparedPerson } from "@/domains/meetings/prepare";
import { localDate, localTime } from "@/lib/time";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Préparer un rendez-vous" };

const INVITATION: Record<PreparedPerson["invitation"], string> = {
  none: "sans réponse connue",
  invited: "invitée, sans réponse",
  accepted: "a accepté",
  declined: "a décliné",
  tentative: "peut-être",
  no_reply: "n'a pas répondu",
};
const PRESENCE: Partial<Record<PreparedPerson["presence"], string>> = {
  onsite: "sur place",
  remote: "à distance",
  absent: "absente",
};
const status = (p: PreparedPerson) =>
  PRESENCE[p.presence] ?? (p.invitation === "none" && p.origin === "linked" ? "reliée dans SYLAS" : INVITATION[p.invitation]);

function Commitments({ title, list }: { title: string; list: Commitment[] }) {
  if (!list.length) return null;
  return (
    <section>
      <h3 className="lbl tiny">{title}</h3>
      <ul className="list" style={{ gap: 6 }}>
        {list.map((c) => (
          <li key={c.key} className="row">
            <Link href={c.href}>{c.text}</Link>
            <span className="tiny muted">{[c.who, c.dueOn && formatDay(c.dueOn)].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Préparer un rendez-vous (Communication V7, étape 10C) : ce que SYLAS sait, réuni pour CETTE date, avec ses sources.
 * Page privée, recalculée à chaque ouverture ; rien n'est envoyé aux invités.
 */
export default async function PreparePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ occurrence?: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  const asked = new Date((await searchParams).occurrence ?? "");
  const prep = await prepareMeeting(getPool(), getKeyring(), id, Number.isNaN(asked.getTime()) ? null : asked);
  if (!prep) notFound();
  const mine = prep.commitments.filter((c) => c.side === "mine");
  const theirs = prep.commitments.filter((c) => c.side === "theirs");
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href={`/agenda/evenements/${id}?occurrence=${encodeURIComponent(prep.start.toISOString())}`}>← Le rendez-vous</Link>
        </p>
        <h1 className="page-title">Préparer : {prep.title}</h1>
        <p className="page-intro">
          {prep.allDay ? formatDayLong(localDate(prep.start)) : `${formatDateTime(prep.start)} → ${localTime(prep.end)}`}
          {prep.location && ` · ${prep.location}`}
          {prep.cancelled && " · annulé"}
        </p>
        <p className="tiny muted">Visible de toi seul, pour cette date. Rien n&apos;est envoyé aux invités.</p>
      </div>
      <div className="g">
        <Panel id="objectif" title="Objectif" span={7}>
          <ObjectiveForm
            key={prep.objective ?? ""}
            eventId={prep.eventId}
            occurrenceStart={prep.start.toISOString()}
            objective={prep.objective}
          />
          {prep.notes && (
            <>
              <p className="lbl tiny" style={{ marginTop: 12 }}>
                Notes de l&apos;événement
              </p>
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{prep.notes}</p>
            </>
          )}
        </Panel>
        <Panel id="engagements" title="Engagements ouverts" aside={<b>{prep.commitments.length}</b>} span={5}>
          {prep.commitments.length === 0 ? (
            <Empty>Rien en attente, ni de toi, ni de ces personnes.</Empty>
          ) : (
            <div className="stack">
              <Commitments title="De ton côté" list={mine} />
              <Commitments title="De leur côté" list={theirs} />
            </div>
          )}
        </Panel>
        <Panel id="personnes" title="Personnes prévues" aside={<b>{prep.people.length + prep.others.length}</b>} span={12}>
          {prep.people.length === 0 ? (
            <Empty>Aucune personne connue pour ce rendez-vous.</Empty>
          ) : (
            <ul className={styles.people}>
              {prep.people.map((p, i) => (
                <li key={p.id ?? `${i}-${p.name}`} className={styles.item}>
                  <div className={styles.head}>
                    {p.id ? (
                      <Link className={styles.name} href={`/contacts/${p.id}`}>
                        {p.name}
                      </Link>
                    ) : (
                      <span className={styles.name}>{p.name}</span>
                    )}
                    <span className="chip">{status(p)}</span>
                  </div>
                  {(p.jobTitle || p.organization) && (
                    <p className={styles.why}>
                      {p.jobTitle}
                      {p.jobTitle && p.organization && " · "}
                      {p.organization?.id ? (
                        <Link href={`/contacts/organisations/${p.organization.id}`}>{p.organization.name}</Link>
                      ) : (
                        p.organization?.name
                      )}
                    </p>
                  )}
                  {p.id && p.invitation !== "declined" && p.presence !== "absent" && (
                    <>
                      <p style={{ margin: 0 }}>
                        <span className={styles.why}>Dernière rencontre confirmée : </span>
                        {p.lastEncounter ? (
                          <>
                            {factDate(p.lastEncounter)}
                            {p.lastEncounter.place && `, ${p.lastEncounter.place}`}{" "}
                            <span className={styles.why}>
                              (
                              {p.lastEncounter.href ? (
                                <Link href={p.lastEncounter.href}>{p.lastEncounter.source}</Link>
                              ) : (
                                p.lastEncounter.source
                              )}
                              )
                            </span>
                          </>
                        ) : (
                          "aucune"
                        )}
                      </p>
                      {p.exchanges.length === 0 ? (
                        <p className={styles.why}>Aucun échange connu.</p>
                      ) : (
                        <ul className={styles.sub} aria-label={`Échanges avec ${p.name}`}>
                          {p.exchanges.map((x) => (
                            <li key={x.key}>
                              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                                {x.action}
                                {x.detail ? ` : ${x.detail}` : ""}
                              </span>
                              <span className={styles.why}>
                                {formatDay(localDate(x.at))} · {x.why} · {x.href ? <Link href={x.href}>{x.source}</Link> : x.source}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {prep.others.length > 0 && (
            <p className="tiny muted" style={{ marginTop: 12 }}>
              Aussi : {prep.others.join(", ")}.
            </p>
          )}
        </Panel>
        <Panel id="taches" title="Tâches ouvertes" aside={<b>{prep.tasks.length}</b>} span={6}>
          {prep.tasks.length === 0 ? (
            <Empty>Aucune tâche reliée à ce rendez-vous ni à ces personnes.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {prep.tasks.map((t) => (
                <li key={t.id} className="row">
                  <Link href={`/taches/${t.id}`}>{t.title}</Link>
                  <span className="tiny muted">{[t.about, t.dueOn && formatDay(t.dueOn)].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="documents" title="Documents" aside={<b>{prep.documents.length}</b>} span={6}>
          {prep.documents.length === 0 ? (
            <Empty>Aucun document relié. Papiers d&apos;identité et de santé ne sont jamais montrés ici.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {prep.documents.map((d) => (
                <li key={d.id} className="row">
                  <Link href={`/documents/${d.id}`}>{d.title}</Link>
                  <span className="tiny muted">{d.about}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {prep.missing.length > 0 && (
          <Panel id="manques" title="Ce qui manque" span={12}>
            <ul className="list" style={{ gap: 6 }}>
              {prep.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}
