import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { SuggestionCard, TouchCard } from "@/components/crm/touch-card";
import { suggestionView, touchView } from "@/components/crm/touch-view";
import styles from "@/components/crm/relations.module.css";
import { GIFT_STATUS, listGifts, OCCASIONS } from "@/domains/crm/gifts";
import { listPeople } from "@/domains/crm/people";
import { listTouches, suggestTouches } from "@/domains/crm/touch";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Relations à entretenir" };

/** Communication V7, étape 10C (C12) : les rappels actifs, les rythmes proposés, les cadeaux et anniversaires à venir. */
export default async function RelationsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [touches, suggestions, gifts, birthdays] = await Promise.all([
    listTouches(pool, { today }),
    suggestTouches(pool, { limit: 8 }),
    listGifts(pool, { status: ["idea", "bought"] }),
    listPeople(pool, { birthdayWithinDays: 60, sort: "birthday", limit: 20 }),
  ]);
  const due = touches.filter((t) => t.state === "due");
  const others = touches.filter((t) => t.state !== "due");
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / relations
        </p>
        <h1 className="page-title">Relations à entretenir</h1>
        <p className="page-intro">
          Un rappel n&apos;existe que si tu l&apos;actives, personne par personne. SYLAS ne contacte jamais quelqu&apos;un à ta place, et un
          rappel ignoré n&apos;éloigne personne dans « Mon réseau ».
        </p>
      </div>
      <Panel id="a-reprendre" title="À reprendre" aside={<b>{due.length}</b>} span={12}>
        {due.length === 0 ? (
          <Empty>Personne à relancer aujourd&apos;hui.</Empty>
        ) : (
          <ul className={styles.people}>
            {due.map((t) => (
              <li key={t.personId}>
                <TouchCard touch={touchView(t)} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {others.length > 0 && (
        <Panel id="suivies" title="Suivies" aside={<b>{others.length}</b>} span={12}>
          <ul className={styles.people}>
            {others.map((t) => (
              <li key={t.personId}>
                <TouchCard touch={touchView(t)} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel id="proposees" title="Rythmes proposés" aside="Inactifs" span={12}>
        {suggestions.length === 0 ? (
          <Empty>Rien à proposer : active un rappel depuis l&apos;onglet « Relation » d&apos;une fiche.</Empty>
        ) : (
          <ul className={styles.people}>
            {suggestions.map((s) => (
              <li key={s.personId}>
                <SuggestionCard suggestion={suggestionView(s)} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="g">
        <Panel id="anniversaires" title="Anniversaires, 60 jours" aside={<b>{birthdays.length}</b>} span={6}>
          {birthdays.length === 0 ? (
            <Empty>Aucun anniversaire connu d&apos;ici là.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {birthdays.map((p) => (
                <li key={p.id} className="row">
                  <Link href={`/contacts/${p.id}?onglet=relation#cadeaux`}>{p.displayName}</Link>
                  <span className="tiny muted">
                    {p.nextBirthday!.inDays === 0 ? "aujourd'hui" : formatDay(p.nextBirthday!.date)}
                    {p.nextBirthday!.age ? ` · ${p.nextBirthday!.age} ans` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="cadeaux-prevus" title="Cadeaux prévus" aside={<b>{gifts.length}</b>} span={6}>
          {gifts.length === 0 ? (
            <Empty>Aucun cadeau en cours.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {gifts.map((g) => (
                <li key={g.id} className="row">
                  <span>
                    <Link href={`/contacts/${g.personId}?onglet=relation#cadeaux`}>{g.title}</Link>
                    <span className="tiny muted">
                      {" "}
                      · {g.personName} · {OCCASIONS[g.occasion]}
                      {g.targetDate ? ` ${formatDay(g.targetDate)}` : ""}
                    </span>
                  </span>
                  <span className="chip">{GIFT_STATUS[g.status]}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
