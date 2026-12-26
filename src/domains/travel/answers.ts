import { formatMoney } from "./money";
import { sortWishes, whenLabel, WISH_PRIORITY_LABELS, type WishRow } from "./wish-compare";
import { addDays } from "../../lib/time";
import { countryCodeFromName, countryName } from "./countries";
import { normName } from "./pin-traveler";
import { computeAtlasStats, datedVisits, periodOfYears, type AtlasFacts, type AtlasPlace } from "./stats";

/**
 * Réponses de l'atlas pour l'assistant (lot 7) : « Combien de jours en
 * Turquie ? », « Combien de pays ? », « Quand suis-je allé à … ? ». Pur : les
 * faits viennent de `loadAtlasFacts`, les chiffres de `stats.ts` — l'assistant
 * ne calcule rien, il lit.
 *
 * Chaque réponse dit sa méthode et ce qu'elle ne sait pas (lieux sans date,
 * lieux à confirmer) : un séjour n'est jamais inventé. `sensitive` dit si le
 * texte porte des noms de lieux ou de voyages, qui peuvent venir d'un
 * import : l'appelant les traite alors comme une donnée venue de l'extérieur.
 */
export type AtlasQuestion =
  | { about: "summary" }
  | { about: "country"; country: string; detail?: boolean }
  | { about: "place"; place: string }
  | { about: "year"; year: number }
  | { about: "wishlist" };

export type AtlasAnswer = { text: string; sensitive: boolean };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const fr = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const MAX_NAMES = 15;
const names = (list: readonly string[]) =>
  list.slice(0, MAX_NAMES).join(", ") + (list.length > MAX_NAMES ? ` et ${list.length - MAX_NAMES} de plus` : "");

/** Les jours et les nuits documentés d'une suite de visites : chaque jour compté une fois, même si deux visites se recouvrent. */
function span(visits: readonly { from: string; to: string }[], today: string) {
  const days = new Set<string>();
  const nights = new Set<string>();
  for (const v of visits) {
    const end = v.to > today ? today : v.to;
    for (let day = v.from; day <= end; day = addDays(day, 1)) {
      days.add(day);
      if (day < end) nights.add(day);
    }
  }
  return { days: days.size, nights: nights.size };
}

const status = (p: AtlasPlace) =>
  p.firstVisitedOn
    ? "visité (daté)"
    : p.presence === "confirmed"
      ? "visité, sans date"
      : p.presence === "wishlist"
        ? "souhait"
        : "à confirmer";

function summary(facts: AtlasFacts, today: string): AtlasAnswer {
  const stats = computeAtlasStats(facts, { today });
  const figure = (id: string) => stats.sections.flatMap((s) => s.figures).find((f) => f.id === id);
  const read = (id: string) => {
    const f = figure(id);
    return f
      ? `- ${f.label} : ${f.nature === "unavailable" ? "indisponible" : f.text}${f.nature === "estimate" ? " (estimation)" : ""}`
      : null;
  };
  const c = stats.coverage;
  const lines = [
    "Atlas d'Alex, depuis toujours (visites datées et lieux confirmés sans date) :",
    ...["countries", "continents", "eu", "mediterranean", "capitals", "places", "trips", "nights", "km"].map(read),
    `- Ce qui est daté : ${plural(c.datedTrips, "voyage")}, ${plural(c.datedPlaces, "lieu", "lieux")}${c.from && c.to ? `, du ${fr(c.from)} au ${fr(c.to)}` : ""}.`,
    c.confirmedUndated
      ? `- ${plural(c.confirmedUndated, "lieu confirmé", "lieux confirmés")} sans date : ${c.confirmedUndated > 1 ? "comptés" : "compté"} depuis toujours, dans aucune année.`
      : null,
    c.toConfirm
      ? `- ${plural(c.toConfirm, "lieu", "lieux")} « à confirmer » : ${c.toConfirm > 1 ? "comptés" : "compté"} nulle part avant la confirmation d'Alex.`
      : null,
    "Détail et méthode de chaque chiffre : /voyages/statistiques",
  ];
  return { text: lines.filter(Boolean).join("\n"), sensitive: false };
}

function country(facts: AtlasFacts, today: string, asked: string, detail: boolean): AtlasAnswer {
  const code = countryCodeFromName(asked);
  if (!code)
    return { text: "Pays non reconnu. Donne son nom en français ou en anglais, ou son code à deux lettres (« TR »).", sensitive: false };
  const name = countryName(code);
  const places = facts.places.filter((p) => p.countryCode === code);
  if (!places.length) return { text: `${name} : aucun lieu dans l'atlas d'Alex.`, sensitive: false };
  const visits = datedVisits(facts, today).filter((v) => v.place.countryCode === code);
  const { days, nights } = span(visits, today);
  const undated = places.filter((p) => !p.firstVisitedOn && p.presence === "confirmed");
  const toConfirm = places.filter((p) => !p.firstVisitedOn && p.presence !== "confirmed" && p.presence !== "wishlist");
  const wishes = places.filter((p) => !p.firstVisitedOn && p.presence === "wishlist");
  const dated = [...new Set(visits.map((v) => v.place.id))].length;
  const tripIds = [...new Set(visits.map((v) => v.tripId).filter((id): id is string => id !== null))];
  const lines = [`${name} (${code}) dans l'atlas d'Alex :`];
  if (visits.length) {
    const first = visits.reduce((a, b) => (a.from <= b.from ? a : b)).from;
    const last = visits.reduce((a, b) => (a.to >= b.to ? a : b)).to;
    lines.push(
      `- Jours documentés : ${days} (${plural(nights, "nuit")}), sur ${plural(tripIds.length, "voyage daté", "voyages datés")} et ${plural(dated, "lieu daté", "lieux datés")}.`,
      `- Première visite datée : ${fr(first)}. Dernière : ${fr(last > today ? today : last)}.`,
      "- Méthode : jours du calendrier couverts par les étapes datées et les jours de visite, chacun compté une fois.",
    );
  } else {
    lines.push("- Aucune visite datée : le nombre de jours est INCONNU (ne pas répondre zéro).");
  }
  if (undated.length)
    lines.push(`- ${plural(undated.length, "lieu confirmé", "lieux confirmés")} sans date : Alex y est allé, la durée n'est pas connue.`);
  if (toConfirm.length) lines.push(`- ${plural(toConfirm.length, "lieu", "lieux")} « à confirmer » : pas compté.`);
  if (wishes.length) lines.push(`- ${plural(wishes.length, "souhait")}.`);
  if (!visits.length && !undated.length) lines.push("- Pays non compté comme visité à ce stade.");
  if (!detail) return { text: lines.join("\n"), sensitive: false };
  const trips = facts.trips.filter((t) => tripIds.includes(t.id));
  if (trips.length) lines.push(`- Voyages : ${names(trips.map((t) => `${t.title} (${fr(t.startsOn!)} → ${fr(t.endsOn!)})`))}.`);
  lines.push(`- Lieux : ${names([...places].sort((a, b) => a.name.localeCompare(b.name, "fr")).map((p) => `${p.name} (${status(p)})`))}.`);
  return { text: lines.join("\n"), sensitive: true };
}

function place(facts: AtlasFacts, today: string, asked: string): AtlasAnswer {
  const wanted = normName(asked);
  if (!wanted) return { text: "Nom de lieu vide.", sensitive: false };
  const exact = facts.places.filter((p) => normName(p.name) === wanted);
  const found = exact.length ? exact : facts.places.filter((p) => normName(p.name).includes(wanted));
  if (!found.length) return { text: "Aucun lieu de ce nom dans l'atlas d'Alex.", sensitive: false };
  const visits = datedVisits(facts, today);
  const trips = new Map(facts.trips.map((t) => [t.id, t]));
  const lines = found.slice(0, 6).map((p) => {
    const mine = visits.filter((v) => v.place.id === p.id);
    const { days, nights } = span(mine, today);
    const stays = mine.map(
      (v) =>
        `${v.from === v.to ? fr(v.from) : `${fr(v.from)} → ${fr(v.to)}`}${v.tripId ? ` (${trips.get(v.tripId)?.title ?? "voyage"})` : ""}`,
    );
    return `- ${p.name}${p.countryCode ? `, ${countryName(p.countryCode)}` : ""} : ${status(p)}${
      mine.length ? ` · ${plural(days, "jour documenté", "jours documentés")}, ${plural(nights, "nuit")} · ${names(stays)}` : ""
    } · fiche : /voyages/lieux/${p.id}`;
  });
  if (found.length > 1)
    lines.unshift(
      `${found.length} lieux portent ce nom ou s'en approchent${found.length > 6 ? " (les 6 premiers)" : ""} : demande à Alex lequel.`,
    );
  return { text: lines.join("\n"), sensitive: true };
}

function year(facts: AtlasFacts, today: string, y: number): AtlasAnswer {
  const stats = computeAtlasStats(facts, { today, period: periodOfYears(y, y) });
  const row = stats.years.find((r) => r.year === y);
  if (!row || (!row.trips && !row.places))
    return {
      text: `${y} : rien de daté dans l'atlas d'Alex. Les lieux visités sans date ne sont rattachés à aucune année.`,
      sensitive: false,
    };
  return {
    text: [
      `${y} dans l'atlas d'Alex (ce qui est daté seulement) :`,
      `- ${plural(row.trips, "voyage")}, ${plural(row.nights, "nuit")}, ${plural(row.places, "lieu", "lieux")}, ${Math.round(row.km)} km entre étapes à vol d'oiseau (estimation).`,
      row.newCountries.length
        ? `- Nouveaux pays : ${row.newCountries.map((c) => countryName(c)).join(", ")}.`
        : "- Aucun nouveau pays daté cette année-là.",
      `Bilan de l'année : /voyages/bilan?annee=${y}`,
    ].join("\n"),
    sensitive: false,
  };
}

function wishlist(facts: AtlasFacts, details: readonly WishRow[] = []): AtlasAnswer {
  const wishes = facts.places.filter((p) => !p.firstVisitedOn && p.presence === "wishlist");
  if (!wishes.length) return { text: "Aucun souhait dans l'atlas d'Alex.", sensitive: false };
  const by = new Map<string, string[]>();
  for (const p of wishes) by.set(p.countryCode ?? "", [...(by.get(p.countryCode ?? "") ?? []), p.name]);
  const lines = [...by.entries()]
    .sort((a, b) => countryName(a[0] || null).localeCompare(countryName(b[0] || null), "fr"))
    .map(([code, list]) => `- ${code ? countryName(code) : "Sans pays"} : ${names(list.sort((a, b) => a.localeCompare(b, "fr")))}`);
  // Le détail noté par Alex (Voyages › Souhaits), pour les souhaits qui en ont un, du plus prioritaire au moins.
  const open = new Set(wishes.map((p) => p.id));
  const detailed = sortWishes(
    details.filter((w) => open.has(w.placeId) && wishDetail(w) !== null),
    "priorite",
  );
  const extra = detailed.length ? ["Détail noté par Alex :", ...detailed.map((w) => `- ${w.name} : ${wishDetail(w)}`)] : [];
  return { text: [`${plural(wishes.length, "souhait")} :`, ...lines, ...extra].join("\n"), sensitive: true };
}

/** « priorité haute, été 2027, 8 jours, budget 1 200 €, 300 € mis de côté » ; null si rien n'est noté. */
function wishDetail(w: WishRow): string | null {
  const parts = [
    w.priority ? `priorité ${WISH_PRIORITY_LABELS[w.priority].toLowerCase()}` : null,
    whenLabel(w)?.toLowerCase() ?? null,
    w.days ? plural(w.days, "jour") : null,
    w.budgetCents !== null ? `budget ${formatMoney(w.budgetCents, "EUR")}` : null,
    w.savedCents !== null ? `${formatMoney(w.savedCents, "EUR")} mis de côté` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** `extras.wishes` : le détail des souhaits, quand l'appelant l'a lu (`listWishes`). Sans lui, la liste reste nue. */
export function answerAtlas(
  facts: AtlasFacts,
  question: AtlasQuestion,
  today: string,
  extras: { wishes?: readonly WishRow[] } = {},
): AtlasAnswer {
  switch (question.about) {
    case "summary":
      return summary(facts, today);
    case "country":
      return country(facts, today, question.country, question.detail ?? false);
    case "place":
      return place(facts, today, question.place);
    case "year":
      return year(facts, today, question.year);
    case "wishlist":
      return wishlist(facts, extras.wishes);
  }
}
