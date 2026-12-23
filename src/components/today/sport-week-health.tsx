"use client";

import { useEffect, useState } from "react";
import type { SportWeekHealth } from "@/lib/health-tiles";

const whole = (value: number) => Math.round(value).toLocaleString("fr-BE");
const kg = (value: number) => value.toLocaleString("fr-BE", { maximumFractionDigits: 1 });

/**
 * Les pas d'hier et le poids, dans la ligne « Sport, cette semaine ». Ce sont des données de santé :
 * le serveur ne les envoie que zone ouverte, et elles disparaissent seules à l'heure où la zone se
 * referme, comme la grille « Santé générale » juste dessous (qui, elle, relit la page).
 */
export function SportWeekHealthStats({ health, closesAt }: { health: SportWeekHealth; closesAt: string }) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, Date.parse(closesAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [closesAt]);
  if (expired) return null;

  const { stepsYesterday, stepsUsual, weightKg, idealWeightKg } = health;
  const stepsGood = stepsYesterday !== null && stepsUsual !== null && stepsYesterday >= stepsUsual;
  const gap = weightKg !== null && idealWeightKg !== null ? Math.round((weightKg - idealWeightKg) * 10) / 10 : null;
  return (
    <>
      {stepsYesterday !== null && (
        <div data-reached={stepsGood || undefined}>
          <dt>Pas hier</dt>
          <dd className="mono">{whole(stepsYesterday)}</dd>
          <dd className="sport-week-note">
            {stepsUsual === null
              ? "pas encore d'habitude à comparer"
              : stepsGood
                ? `bien : au-dessus de ton habitude (${whole(stepsUsual)})`
                : `sous ton habitude (${whole(stepsUsual)})`}
          </dd>
        </div>
      )}
      {weightKg !== null && (
        <div data-reached={gap === 0 || undefined}>
          <dt>Poids</dt>
          <dd className="mono">
            {kg(weightKg)}
            <span className="sport-week-of"> kg</span>
          </dd>
          <dd className="sport-week-note">
            {gap === null
              ? "poids idéal à noter dans ta fiche santé"
              : gap === 0
                ? `poids idéal atteint (${kg(idealWeightKg!)} kg)`
                : `idéal ${kg(idealWeightKg!)} kg · ${gap > 0 ? "+" : "−"} ${kg(Math.abs(gap))} kg`}
          </dd>
        </div>
      )}
    </>
  );
}
