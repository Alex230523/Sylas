/** Les mois et les périodes d'« Évolution » : pur, partagé entre le serveur et l'écran (Communication V7, étape 09D). */
export type Day = string;
export const monthNumber = (day: Day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
export const dayNumber = (day: Day) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
export function monthAt(firstMonth: string, index: number): string {
  const n = monthNumber(`${firstMonth}-01`) + index;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
}
/** Le jour auquel un mois se lit : son dernier jour, ou aujourd'hui pour le mois en cours. */
export function referenceDay(month: string, today: Day): Day {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return last > today ? today : last;
}
export const activeOn = (period: { from: Day; to: Day | null }, day: Day) => period.from <= day && (period.to === null || period.to >= day);
