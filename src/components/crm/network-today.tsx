import Link from "@/components/link";
import type { NetworkView } from "@/domains/crm/network";
import { contactAgo } from "@/domains/crm/network-colors";
import { cadenceLabel, latest, type Touch } from "@/domains/crm/touch-rules";
import { daysBetween, localDate } from "@/lib/time";
import styles from "./map.module.css";
import { NetworkQuestions } from "./network-questions";

/**
 * « Ma carte » : le volet « À faire avec ton réseau ». Rien de nouveau n'y est calculé : les rappels dépassés de
 * « Relations à entretenir », les anniversaires proches, et les questions de la carte, réunis là où on regarde.
 */
const SHOWN = 4;

export type SoonBirthday = { id: string; name: string; inDays: number; age: number | null };

const inDaysText = (n: number) => (n === 0 ? "aujourd'hui" : n === 1 ? "demain" : `dans ${n} jours`);

export function NetworkToday({
  touches,
  birthdays,
  questions,
  today,
}: {
  touches: Touch[];
  birthdays: SoonBirthday[];
  questions: NetworkView["questions"];
  today: string;
}) {
  // Une personne dont on attend déjà une réponse par mail a sa relance : pas de second rappel ici non plus.
  const due = touches.filter((t) => t.state === "due" && !t.awaitingReply);
  const active = touches.filter((t) => t.state !== "paused").length;
  return (
    <>
      <section className="panel" aria-labelledby="a-faire-reseau">
        <h2 id="a-faire-reseau" className="lbl">
          <span>À faire avec ton réseau</span>
        </h2>
        <div className={styles.tile} data-tone={due.length ? "warning" : undefined}>
          <h3 className={styles.tileTitle}>À recontacter{due.length > 0 && <span> · {due.length}</span>}</h3>
          {due.length === 0 ? (
            <p className="tiny">
              {active
                ? `Personne aujourd'hui. ${active} rappel${active > 1 ? "s" : ""} actif${active > 1 ? "s" : ""}.`
                : "Aucun rappel actif. Choisis une personne sur la carte pour régler le sien."}
            </p>
          ) : (
            <ul className={styles.lines} aria-label="Personnes à recontacter">
              {due.slice(0, SHOWN).map((t) => {
                const last = latest(t.lastExchange, t.lastEncounter);
                return (
                  <li key={t.personId} className={styles.line}>
                    <div>
                      <Link href={`/contacts/${t.personId}?onglet=relation`}>{t.name}</Link>
                      <p className="tiny">
                        Dernier contact : {contactAgo(last ? daysBetween(localDate(last), today) : null)}. Tu voulais des nouvelles{" "}
                        {cadenceLabel(t.days)}.
                      </p>
                    </div>
                    <Link className="btn small primary" href={`/contacts/${t.personId}?onglet=relation#message`}>
                      Préparer un message<span className="sr"> pour {t.name}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="tiny">
            {due.length > SHOWN && `Et ${due.length - SHOWN} de plus. `}
            <Link href="/contacts/relations">Toutes les relations à entretenir</Link>
          </p>
          <p className="tiny muted">Quand un délai est dépassé, SYLAS te prévient une fois par une notification.</p>
        </div>
        {birthdays.length > 0 && (
          <div className={styles.tile}>
            <h3 className={styles.tileTitle}>Bientôt</h3>
            <ul className={styles.lines} aria-label="Anniversaires proches">
              {birthdays.map((b) => (
                <li key={b.id} className={styles.line}>
                  <div>
                    <Link href={`/contacts/${b.id}`}>{b.name}</Link>
                    <p className="tiny">
                      Anniversaire {inDaysText(b.inDays)}
                      {b.age ? ` (${b.age} ans)` : ""}.
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <NetworkQuestions questions={questions} />
    </>
  );
}
