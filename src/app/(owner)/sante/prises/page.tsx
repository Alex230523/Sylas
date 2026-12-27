import Link from "@/components/link";
import { formatLongDate } from "@/components/format";
import { Empty } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { AsNeededButton, SlotList } from "@/components/health/slots";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { localDate } from "@/lib/time";
import { formatDose } from "@/domains/health/format";
import { daySchedule } from "@/domains/health/intakes";
import { listTreatments } from "@/domains/health/treatments";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Prises du jour" };

/**
 * Prises du jour. Sans reconfirmation : les créneaux et « C'est pris » pour
 * chacun, jamais un nom (c'est la page qu'ouvre la notification). Avec une
 * connexion récente : le détail, pris ou sauté un par un, et les prises « au besoin ».
 */
export default async function IntakesPage() {
  const session = await requireOwnerPage();
  const recent = isRecentAuth(session.sessionCreatedAt);
  const pool = getPool();
  const keyring = recent ? getKeyring() : null;
  const today = localDate();
  const now = new Date();
  if (recent) await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "prises" } });
  const [slots, asNeeded] = await Promise.all([
    daySchedule(pool, today, keyring),
    keyring ? listTreatments(pool, keyring).then((list) => list.filter((t) => t.active && t.times.length === 0)) : Promise.resolve([]),
  ]);

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/sante">Santé</Link> / prises
        </p>
        <h1 className="page-title">Prises du jour</h1>
        <p className="page-intro">{formatLongDate(now)}</p>
      </div>
      <section className="panel" aria-labelledby="creneaux">
        <h2 id="creneaux" className="lbl">
          <span>Créneaux</span>
          <span>{slots.reduce((n, s) => n + s.pending, 0)} à prendre</span>
        </h2>
        {slots.length === 0 ? (
          <Empty>Aucune prise prévue aujourd&apos;hui.</Empty>
        ) : (
          <SlotList
            date={today}
            now={now.toISOString()}
            slots={slots.map((s) => ({
              time: s.time,
              at: s.at.toISOString(),
              pending: s.pending,
              total: s.entries.length,
              entries: keyring
                ? s.entries.map((e) => ({ treatmentId: e.treatmentId, name: e.name ?? "", dose: e.dose ?? "", status: e.status }))
                : undefined,
            }))}
          />
        )}
      </section>
      {keyring ? (
        asNeeded.length > 0 && (
          <section className="panel" aria-labelledby="au-besoin">
            <h2 id="au-besoin" className="lbl">
              <span>Au besoin</span>
            </h2>
            <ul className="list">
              {asNeeded.map((t) => (
                <li key={t.id} className="row" style={{ alignItems: "center" }}>
                  <span>
                    {t.name} <span className="tiny muted">· {formatDose(t.dose, t.unit)}</span>
                  </span>
                  <AsNeededButton treatmentId={t.id} name={t.name} />
                </li>
              ))}
            </ul>
          </section>
        )
      ) : (
        <section className="panel" aria-labelledby="detail">
          <h2 id="detail" className="lbl">
            <span>Voir le détail</span>
          </h2>
          <p className="tiny soft">Les noms ne s&apos;affichent qu&apos;après une confirmation de moins de 30 minutes.</p>
          <ReconfirmIdentity />
        </section>
      )}
    </div>
  );
}
