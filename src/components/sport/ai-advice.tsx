import Link from "@/components/link";
import { formatAgo, formatDay } from "@/components/format";
import { Panel } from "@/components/hud";
import type { AdviceAvailability, StoredAdvice } from "@/domains/sport/ai-advice";
import { AiAdviceClear, AiAdviceRefresh, AiPlanApply } from "./ai-advice-buttons";

/**
 * Le conseil sport écrit par l'IA (30/12/2026, ADR 0079), tel que la maquette validée le place : un bandeau et
 * le bilan dans l'Aperçu, un bloc « Conseil » dans Salle et dans Course. Du texte seulement : rien n'est
 * appliqué au plan. Toujours daté, toujours signé du fournisseur.
 */
type Props = { section: "overview" | "gym" | "run"; availability: AdviceAvailability; stored: StoredAdvice | null };

function Signature({ stored, availability }: { stored: StoredAdvice; availability: AdviceAvailability }) {
  return (
    <div className="cluster" style={{ alignItems: "center" }}>
      <span className="tiny soft">
        Écrit par l&apos;IA {formatAgo(stored.generatedAt)}, d&apos;après tes séances (jusqu&apos;au {formatDay(stored.factsDay)}). Un avis,
        pas une consigne.
        {stored.newSessions > 0 && (
          <>
            {" "}
            <b>
              {stored.newSessions} séance{stored.newSessions > 1 ? "s" : ""} faite{stored.newSessions > 1 ? "s" : ""} depuis
            </b>{" "}
            : il ne {stored.newSessions > 1 ? "les" : "la"} connaît pas encore.
          </>
        )}
      </span>
      {availability.available && <AiAdviceRefresh label="Actualiser" />}
    </div>
  );
}

export function AiAdvice({ section, availability, stored }: Props) {
  // Salle et Course : rien tant qu'aucun conseil n'existe (l'Aperçu explique et propose).
  if (section !== "overview" && !stored) return null;

  if (section === "overview") {
    if (!stored) {
      return (
        <Panel id="conseil-ia" title="Conseil par IA" span={12}>
          {availability.available ? (
            <div className="stack">
              <p className="tiny soft">
                {availability.providerLabel} lit tes quatre dernières semaines (séances avec leur cardio moyen, ton ressenti et tes notes,
                séries, objectifs, forme du jour, sommeil) et écrit un avis.{" "}
                {availability.local ? "Ollama tourne chez toi : rien ne quitte ta machine." : "Ces faits partent chez ce fournisseur."}{" "}
                Jamais les données de Strava.
              </p>
              <div className="cluster">
                <AiAdviceRefresh label="Demander un conseil" />
              </div>
            </div>
          ) : (
            <p className="tiny soft">
              Pas activé : {availability.reason}. Pour l&apos;activer, coche « Sport et forme » pour un fournisseur dans{" "}
              <Link href="/reglages/ia">Réglages › IA</Link>. Tant que ce n&apos;est pas coché, rien de ton sport ni de ta santé ne part.
            </p>
          )}
        </Panel>
      );
    }
    return (
      <Panel id="conseil-ia" title="Conseil" span={12}>
        <div className="stack">
          <p>
            <b>{stored.advice.overview.headline}</b>
          </p>
          <p>{stored.advice.overview.text}</p>
          {stored.advice.week.text && (
            <>
              <h3 className="lbl">
                <span>Bilan des quatre dernières semaines</span>
              </h3>
              <p>{stored.advice.week.text}</p>
            </>
          )}
          {stored.plan.length > 0 && (
            <>
              <h3 className="lbl">
                <span>Ta semaine, proposée</span>
              </h3>
              <AiPlanApply
                key={stored.generatedAt.toISOString()}
                lines={stored.plan.map((l) => ({
                  key: l.key,
                  day: formatDay(l.date),
                  time: l.time,
                  minutes: l.minutes,
                  title: l.title,
                  why: l.why,
                  applied: l.appliedAt !== null,
                }))}
              />
            </>
          )}
          <Signature stored={stored} availability={availability} />
          <div className="cluster">
            <AiAdviceClear />
          </div>
        </div>
      </Panel>
    );
  }

  const advice = stored!.advice;
  if (section === "gym") {
    if (!advice.gym.review && !advice.gym.next.length) return null;
    return (
      <Panel id="conseil-ia" title="Conseil · Salle" span={12}>
        <div className="stack">
          {advice.gym.review && <p>{advice.gym.review}</p>}
          {advice.gym.next.length > 0 && (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Prochaine séance proposée">
              <table className="table">
                <caption className="sr">Prochaine séance de salle, proposée par l&apos;IA</caption>
                <thead>
                  <tr>
                    <th scope="col">Exercice</th>
                    <th scope="col">Proposé</th>
                    <th scope="col">Pourquoi</th>
                  </tr>
                </thead>
                <tbody>
                  {advice.gym.next.map((n) => (
                    <tr key={n.ref}>
                      <td>{stored!.exercises[n.ref] ?? "Exercice"}</td>
                      <td className="mono">{n.proposal}</td>
                      <td className="tiny">{n.why}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Signature stored={stored!} availability={availability} />
        </div>
      </Panel>
    );
  }

  if (!advice.run.gap && !advice.run.next.length) return null;
  return (
    <Panel id="conseil-ia" title="Conseil · Course" span={12}>
      <div className="stack">
        {advice.run.gap && <p>{advice.run.gap}</p>}
        {advice.run.next.length > 0 && (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Prochaines sorties proposées">
            <table className="table">
              <caption className="sr">Prochaines sorties, proposées par l&apos;IA</caption>
              <thead>
                <tr>
                  <th scope="col">Jour</th>
                  <th scope="col">Sortie</th>
                  <th scope="col">Pourquoi</th>
                </tr>
              </thead>
              <tbody>
                {advice.run.next.map((n) => (
                  <tr key={`${n.day}-${n.session}`}>
                    <td className="mono">{formatDay(n.day)}</td>
                    <td>{n.session}</td>
                    <td className="tiny">{n.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Signature stored={stored!} availability={availability} />
      </div>
    </Panel>
  );
}

/** Le bilan du mois écrit par l'IA, sous les chiffres calculés par SYLAS ; rien tant qu'aucun conseil ne le contient. */
export function AiMonthText({ stored }: { stored: StoredAdvice | null }) {
  const text = stored?.advice.month?.text;
  if (!text) return null;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <p style={{ margin: 0 }}>{text}</p>
      <p className="tiny soft" style={{ margin: 0 }}>
        Écrit par l&apos;IA {formatAgo(stored!.generatedAt)}, d&apos;après les chiffres ci-dessus. Un avis, pas une consigne.
      </p>
    </div>
  );
}
