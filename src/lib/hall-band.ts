import { addDays } from "./time";

/**
 * Le bandeau Hall of Fame d'Aujourd'hui (plan unique 17), pur : le souvenir
 * d'il y a un an en premier (souligné d'or), puis les plus récents. Les
 * entrées viennent de la frise de vie (`lifeTimeline`) : rien n'est recopié.
 */
export type BandEntry = {
  id: string;
  day: string;
  kind: "trip" | "ticket" | "trophy" | "bucket";
  title: string;
  detail: string | null;
  href: string;
  photo: string | null;
};

export type BandCard = BandEntry & {
  /** « Il y a un an aujourd'hui » (jour exact) ou « Il y a un an » (à trois jours près) ; rien sinon. */
  anniversary: "exact" | "near" | null;
};

/** Assez pour remplir une rangée sur grand écran ; le reste est dans « Tout le Hall of Fame ». */
export const BAND_SIZE = 8;

const lastYear = (today: string) => {
  const [y, m, d] = today.split("-");
  // Le 29 février n'existe pas tous les ans : on retombe sur le 28.
  return m === "02" && d === "29" ? `${Number(y) - 1}-02-28` : `${Number(y) - 1}-${m}-${d}`;
};

const gap = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000;

export function hallBand(entries: readonly BandEntry[], today: string, size = BAND_SIZE): BandCard[] {
  const anniversary = lastYear(today);
  const [from, to] = [addDays(anniversary, -3), addDays(anniversary, 3)];
  // Le plus proche du jour exact ; à égalité, celui qui a une photo.
  const memory =
    [...entries]
      .filter((e) => e.day >= from && e.day <= to)
      .sort((a, b) => gap(a.day, anniversary) - gap(b.day, anniversary) || Number(Boolean(b.photo)) - Number(Boolean(a.photo)))[0] ?? null;
  const recent = [...entries]
    .filter((e) => e !== memory && e.day <= today)
    .sort((a, b) => b.day.localeCompare(a.day) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title, "fr"));
  return [
    ...(memory ? [{ ...memory, anniversary: memory.day === anniversary ? ("exact" as const) : ("near" as const) }] : []),
    ...recent.map((e) => ({ ...e, anniversary: null })),
  ].slice(0, size);
}

const SHORT = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", timeZone: "UTC" });
const MONTH_YEAR = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });

/** « 12 déc. » ce mois-ci et le précédent, « septembre » plus tôt dans l'année, « juin 2025 » avant (maquette). */
export function bandDate(day: string, today: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (gap(day, today) <= 62) return SHORT.format(date);
  return day.slice(0, 4) === today.slice(0, 4) ? MONTH.format(date) : MONTH_YEAR.format(date);
}

export const BAND_KIND_LABELS: Record<BandEntry["kind"], string> = {
  trip: "Voyage",
  ticket: "Billet",
  trophy: "Trophée",
  bucket: "Bucket list",
};

/** L'étiquette dorée de la carte. */
export function bandLabel(card: BandCard, today: string): string {
  if (card.anniversary === "exact") return "Il y a un an aujourd'hui";
  if (card.anniversary === "near") return `Il y a un an · ${SHORT.format(new Date(`${card.day}T12:00:00Z`))}`;
  return `${BAND_KIND_LABELS[card.kind]} · ${bandDate(card.day, today)}`;
}
