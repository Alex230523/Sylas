import { addDays } from "../../lib/time";
import { countryName } from "./countries";
import { budgetInEuroCents, distinctSpending, formatBudget, formatMoney, needsRate } from "./money";
import type { TravelNetwork } from "./network";
import { distinctSport, sportSummary, type SportPart } from "./sport-totals";
import { buildTimeline, computeAtlasStats, periodOfYears, type AtlasFacts } from "./stats";

/**
 * « Mon année en voyages » (atlas, fonction E) : un récit en sept séquences,
 * recalculé à chaque lecture à partir des faits. Pur, sans modèle d'IA : ce
 * sont des phrases construites sur des chiffres vérifiables.
 *
 * Le bilan marche avec une couverture partielle et le dit. Rien n'est placé
 * dans une année sans date connue. La version partageable (`shared`) retire
 * le budget, les noms des contacts, les notes et les liens vers SYLAS.
 * Les choix d'Alex (ordre, séquences masquées, titre, conclusion) viennent de
 * `custom` : un recalcul ne les efface pas.
 */
export const REVIEW_SEQUENCES = ["ouverture", "decouvertes", "parcours", "moments", "rencontres", "budget", "conclusion"] as const;
export type ReviewSequenceId = (typeof REVIEW_SEQUENCES)[number];

export const REVIEW_TITLES: Record<ReviewSequenceId, string> = {
  ouverture: "Ouverture",
  decouvertes: "Découvertes",
  parcours: "Parcours",
  moments: "Moments",
  rencontres: "Rencontres",
  budget: "Budget",
  conclusion: "Conclusion",
};

export type ReviewCustomization = {
  order: string[];
  hidden: string[];
  title: string | null;
  conclusion: string | null;
  /** Couverture : le voyage choisi par Alex (sinon le choix est automatique), ou aucune. */
  coverTripId?: string | null;
  coverHidden?: boolean;
};

/** Un voyage de l'année qui a une photo de couverture (Immich) : candidat à la couverture du bilan. */
export type CoverCandidate = {
  tripId: string;
  title: string;
  assetId: string;
  startsOn: string;
  days: number;
  photos: number;
  favorites: number;
};
export type ReviewCover = { tripId: string; title: string; assetId: string; chosen: boolean };

/**
 * La couverture du bilan. Le choix d'Alex l'emporte s'il désigne encore un voyage de l'année qui a une photo ;
 * sinon le voyage aux photos favorites les plus nombreuses, puis aux photos les plus nombreuses, puis le plus
 * long, puis le premier de l'année. « Aucune couverture » rend toujours null.
 */
export function pickReviewCover(candidates: readonly CoverCandidate[], custom: ReviewCustomization | null): ReviewCover | null {
  if (custom?.coverHidden || candidates.length === 0) return null;
  const chosen = custom?.coverTripId ? candidates.find((c) => c.tripId === custom.coverTripId) : undefined;
  const best =
    chosen ??
    [...candidates].sort(
      (a, b) =>
        b.favorites - a.favorites ||
        b.photos - a.photos ||
        b.days - a.days ||
        a.startsOn.localeCompare(b.startsOn) ||
        a.tripId.localeCompare(b.tripId),
    )[0]!;
  return { tripId: best.tripId, title: best.title, assetId: best.assetId, chosen: Boolean(chosen) };
}
export type ReviewItem = { label: string; detail?: string; href?: string };
export type ReviewSequence = { id: ReviewSequenceId; number: string; title: string; lines: string[]; items: ReviewItem[] };
export type YearReview = {
  year: number;
  title: string;
  shared: boolean;
  /** Vrai tant que l'année n'est pas finie ou que rien n'y est daté. */
  partial: boolean;
  /** Photo de couverture (version privée seulement) ; null : aucune photo, Immich pas branché, ou « aucune » choisie. */
  cover: ReviewCover | null;
  sequences: ReviewSequence[];
  /** Séquences disponibles mais masquées par Alex : à proposer dans les réglages. */
  hidden: ReviewSequenceId[];
  /** Séquences sans matière cette année (ou sans droit) : absentes, et dites. */
  missing: { id: ReviewSequenceId; reason: string }[];
};

/** Dépensé (toujours en euros) et prévu (dans la monnaie du budget, avec son taux s'il est noté) : voir `money.ts`. */
export type TripMoney = {
  tripId: string;
  title: string;
  spentCents: number;
  budgetCents: number | null;
  currency: string;
  rate?: number | null;
  parts?: readonly { id: string; cents: number }[];
};
export type ReviewInput = {
  year: number;
  today: string;
  facts: AtlasFacts;
  network: TravelNetwork;
  /** Photos des voyages lues dans Immich, s'il est branché. */
  photos: Record<string, { total: number; favorites: number }>;
  /** `null` : pas demandé, ou module Finances éteint. */
  money: TripMoney[] | null;
  /** Séances de sport par voyage, rapprochées par les dates. `null` ou absent : module Sport éteint, ou pas lu. */
  sport?: Readonly<Record<string, readonly SportPart[]>> | null;
  /** Voyages de l'année qui ont une photo de couverture ; vide ou absent : Immich pas branché, ou aucune photo. */
  covers?: readonly CoverCandidate[];
  custom: ReviewCustomization | null;
};

const s = (n: number) => (n > 1 ? "s" : "");
const day = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", timeZone: "UTC" });
const formatDay = (date: string) => day.format(new Date(`${date}T12:00:00Z`));

export function buildYearReview(input: ReviewInput, options: { shared?: boolean } = {}): YearReview {
  const { year, today, facts, network, custom } = input;
  const shared = options.shared === true;
  const period = periodOfYears(year, year)!;
  const stats = computeAtlasStats(facts, { today, period });
  const figure = (id: string) => stats.sections.flatMap((section) => section.figures).find((f) => f.id === id)!;
  const timeline = buildTimeline(facts, today);
  const events = timeline.events.filter((e) => e.from <= period.to && e.to >= period.from);
  const trips = events.filter((e) => e.kind === "trip");
  const link = (href: string) => (shared ? {} : { href });
  const missing: YearReview["missing"] = [];
  const built = new Map<ReviewSequenceId, Omit<ReviewSequence, "number">>();

  const first = events[0]?.from ?? null;
  const last = events.length
    ? events
        .map((e) => (e.to > today ? today : e.to))
        .sort()
        .at(-1)!
    : null;
  const partial = events.length === 0 || `${year}-12-31` > today;
  built.set("ouverture", {
    id: "ouverture",
    title: REVIEW_TITLES.ouverture,
    lines: [
      first && last
        ? `Période documentée : du ${formatDay(first < period.from ? period.from : first)} au ${formatDay(last > period.to ? period.to : last)} ${year}.`
        : `Rien de daté en ${year} pour l'instant.`,
      `${trips.length} voyage${s(trips.length)}, ${figure("countries").value} pays, ${figure("places").value} lieu${(figure("places").value ?? 0) > 1 ? "x" : ""}, ${figure("nights").value} nuit${s(figure("nights").value ?? 0)}.`,
      `Historique partiel : seul ce qui est daté dans SYLAS apparaît ici${`${year}-12-31` > today ? `, et ${year} n'est pas finie` : ""}.`,
    ],
    items: [],
  });

  const discovered = figure("new_countries").items;
  const seen = new Set<string>();
  const visited = events
    .flatMap((e) => e.stops.map((stop) => ({ stop, on: stop.arriveOn ?? e.from })))
    .filter(({ stop }) => !seen.has(stop.placeId) && seen.add(stop.placeId));
  if (visited.length) {
    built.set("decouvertes", {
      id: "decouvertes",
      title: REVIEW_TITLES.decouvertes,
      lines: [
        discovered.length
          ? `Première visite documentée de ${discovered.length} pays : ${discovered.map((c) => c.label).join(", ")}.`
          : `Aucun pays nouveau en ${year} parmi les visites datées.`,
        `${visited.length} lieu${visited.length > 1 ? "x" : ""}, dans l'ordre connu.`,
        ...(timeline.undated.length
          ? [
              `${timeline.undated.length} lieu${timeline.undated.length > 1 ? "x" : ""} confirmé${s(timeline.undated.length)} sans date : visité${s(timeline.undated.length)}, mais dans aucune année.`,
            ]
          : []),
      ],
      items: visited.map(({ stop, on }) => ({
        label: stop.name,
        detail: [stop.countryCode ? countryName(stop.countryCode) : null, formatDay(on)].filter(Boolean).join(" · "),
        ...link(`/voyages/lieux/${stop.placeId}`),
      })),
    });
  } else missing.push({ id: "decouvertes", reason: `aucune visite datée en ${year}` });

  if (trips.length) {
    const km = trips.reduce((n, t) => n + t.km, 0);
    const sportOf = (tripId: string | null) => (tripId && input.sport?.[tripId]) || [];
    const sport = distinctSport(trips.map((t) => sportOf(t.tripId)));
    built.set("parcours", {
      id: "parcours",
      title: REVIEW_TITLES.parcours,
      lines: [
        `${figure("nights").value} nuit${s(figure("nights").value ?? 0)} en voyage${km ? `, environ ${km} km entre étapes à vol d'oiseau` : ""}.`,
        "Les liaisons entre étapes sont estimées (en pointillés sur une carte) : ce ne sont pas des trajets observés. Deux voyages ne sont pas reliés entre eux.",
        ...(sport.count
          ? [`Sport pendant les voyages : ${sportSummary(sport)} (séances rapprochées par les dates, pas par le lieu).`]
          : []),
      ],
      items: trips.map((t) => ({
        label: t.title,
        detail: [
          `du ${formatDay(t.from)} au ${formatDay(t.to)}`,
          `${t.nights} nuit${s(t.nights)}`,
          t.stops.length ? t.stops.map((stop) => stop.name).join(" ⇢ ") : null,
          t.km ? `≈ ${t.km} km` : null,
          sportOf(t.tripId).length ? `sport : ${sportSummary(distinctSport([sportOf(t.tripId)]))}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        ...link(`/voyages/${t.tripId}`),
      })),
    });
  } else missing.push({ id: "parcours", reason: `aucun voyage daté en ${year}` });

  // Moments : les photos favorites quand Immich en a ; sinon les étapes les plus longues, par leur nom.
  const stays = trips
    .flatMap((t) =>
      t.stops.map((stop) => ({ stop, trip: t, nights: stop.arriveOn && stop.leaveOn ? nightsBetween(stop.arriveOn, stop.leaveOn) : 0 })),
    )
    .sort((a, b) => b.nights - a.nights);
  const withPhotos = trips.filter((t) => (input.photos[t.tripId!]?.total ?? 0) > 0);
  if (trips.length) {
    built.set("moments", {
      id: "moments",
      title: REVIEW_TITLES.moments,
      lines: [
        withPhotos.length
          ? `${withPhotos.reduce((n, t) => n + input.photos[t.tripId!]!.total, 0)} photos dans ${withPhotos.length} voyage${s(withPhotos.length)}, dont ${withPhotos.reduce((n, t) => n + input.photos[t.tripId!]!.favorites, 0)} favorites.`
          : "Sans photographie reliée : les étapes marquantes, par leur nom.",
        ...(stays[0] && stays[0].nights > 0
          ? [`La plus longue étape : ${stays[0].stop.name}, ${stays[0].nights} nuit${s(stays[0].nights)}.`]
          : []),
      ],
      items: withPhotos.length
        ? withPhotos.map((t) => ({
            label: t.title,
            detail: `${input.photos[t.tripId!]!.total} photos, ${input.photos[t.tripId!]!.favorites} favorites`,
            ...link(`/voyages/${t.tripId}#photos`),
          }))
        : stays.slice(0, 6).map(({ stop, nights }) => ({ label: stop.name, detail: nights ? `${nights} nuit${s(nights)}` : undefined })),
    });
  } else missing.push({ id: "moments", reason: `aucun voyage daté en ${year}` });

  if (!network.enabled) missing.push({ id: "rencontres", reason: "le module Contacts est éteint" });
  else {
    const tripIds = new Set(trips.map((t) => t.tripId));
    const met = network.links.filter((l) => l.kind === "encounter" && l.date && l.date >= period.from && l.date <= period.to);
    const together = network.links.filter((l) => l.kind === "trip" && l.tripId && tripIds.has(l.tripId));
    if (met.length + together.length === 0)
      missing.push({ id: "rencontres", reason: `aucune rencontre située ni voyage commun confirmé en ${year}` });
    else {
      const people = new Set([...met, ...together].map((l) => l.personId));
      const companions = new Set(together.map((l) => l.personId));
      const countries = [...new Set([...met, ...together].map((l) => l.countryCode).filter((c): c is string => Boolean(c)))];
      const names = new Map([...met, ...together].map((l) => [l.personId, l.name]));
      built.set("rencontres", {
        id: "rencontres",
        title: REVIEW_TITLES.rencontres,
        lines: [
          `${people.size} personne${s(people.size)} : ${new Set(met.map((l) => l.personId)).size} rencontrée${s(new Set(met.map((l) => l.personId)).size)} en chemin, ${companions.size} en voyage commun confirmé.`,
          ...(countries.length ? [`Dans ${countries.length} pays : ${countries.map((c) => countryName(c)).join(", ")}.`] : []),
          ...(shared ? ["Les noms ne figurent pas dans la version partageable."] : []),
        ],
        // Partage : aucun nom, seulement des comptes par pays.
        items: shared
          ? countries.map((c) => {
              const here = new Set([...met, ...together].filter((l) => l.countryCode === c).map((l) => l.personId)).size;
              return { label: countryName(c), detail: `${here} personne${s(here)}` };
            })
          : [...people].map((id) => {
              const mine = [...met, ...together].filter((l) => l.personId === id);
              return {
                label: names.get(id) ?? "Personne du carnet",
                detail: [
                  ...new Set(
                    mine.map(
                      (l) =>
                        `${l.kind === "trip" ? "voyage commun" : "rencontre"} · ${l.city ?? (l.countryCode ? countryName(l.countryCode) : "lieu non précisé")}`,
                    ),
                  ),
                ].join(" ; "),
                href: `/contacts/${id}`,
              };
            }),
      });
    }
  }

  if (shared) missing.push({ id: "budget", reason: "jamais dans la version partageable" });
  else if (!input.money) missing.push({ id: "budget", reason: "sur demande seulement, et avec le module Finances" });
  else if (!input.money.length) missing.push({ id: "budget", reason: `aucun voyage daté en ${year}` });
  else {
    const budgetOf = (m: TripMoney) => ({ cents: m.budgetCents, currency: m.currency, rate: m.rate ?? null });
    // Une dépense reliée à deux voyages de l'année ne compte qu'une fois.
    const { cents: spent, shared: twice } = distinctSpending(input.money.map((m) => m.parts ?? [{ id: m.tripId, cents: m.spentCents }]));
    const planned = input.money.filter((m) => m.budgetCents !== null);
    const comparable = planned.filter((m) => !needsRate(budgetOf(m)));
    const unrated = planned.length - comparable.length;
    built.set("budget", {
      id: "budget",
      title: REVIEW_TITLES.budget,
      lines: [
        `Dépensé (transactions reliées aux voyages, en euros) : ${formatMoney(spent, "EUR")}.${twice ? ` ${twice} dépense${s(twice)} reliée${s(twice)} à deux voyages : comptée${s(twice)} une fois.` : ""}`,
        planned.length
          ? comparable.length
            ? `Prévu pour ${comparable.length} voyage${s(comparable.length)} : ${formatMoney(
                comparable.reduce((n, m) => n + budgetInEuroCents(budgetOf(m))!, 0),
                "EUR",
              )}.${unrated ? ` ${unrated} budget${s(unrated)} dans une autre monnaie, sans taux noté : non compté${s(unrated)}.` : ""}`
            : `${planned.length} budget${s(planned.length)} dans une autre monnaie, sans taux noté : pas de total prévu.`
          : "Aucun budget prévu n'était saisi.",
        "Seules les dépenses reliées à un voyage comptent ; une dépense non reliée n'apparaît pas. Cette séquence n'entre jamais dans la version partageable.",
      ],
      items: input.money.map((m) => ({
        label: m.title,
        detail: `${formatMoney(m.spentCents, "EUR")}${m.budgetCents !== null ? ` sur ${formatBudget(budgetOf(m))} prévus` : ""}`,
        href: `/voyages/${m.tripId}#budget`,
      })),
    });
  }

  const wishes = facts.places.filter((p) => p.presence === "wishlist" && !p.firstVisitedOn).slice(0, 5);
  const favorites = stays.filter((x) => x.nights > 0).slice(0, 3);
  built.set("conclusion", {
    id: "conclusion",
    title: REVIEW_TITLES.conclusion,
    lines: [
      trips.length
        ? `${year} en une phrase : ${trips.length} voyage${s(trips.length)}, ${figure("nights").value} nuit${s(figure("nights").value ?? 0)}, ${discovered.length} pays nouveau${discovered.length > 1 ? "x" : ""}.`
        : `${year} n'a pas encore de voyage daté dans SYLAS.`,
      ...(favorites.length ? [`Là où tu es resté le plus longtemps : ${favorites.map((f) => f.stop.name).join(", ")}.`] : []),
      wishes.length ? `Souhaits à venir : ${wishes.map((w) => w.name).join(", ")}.` : "Aucun souhait enregistré pour la suite.",
      ...(custom?.conclusion ? [custom.conclusion] : []),
    ],
    items: [],
  });

  // L'ordre d'Alex d'abord, puis ce qu'il n'a pas rangé, dans l'ordre éditorial.
  const order = [...new Set([...(custom?.order ?? []), ...REVIEW_SEQUENCES])].filter((id): id is ReviewSequenceId =>
    built.has(id as ReviewSequenceId),
  );
  const hiddenIds = new Set(custom?.hidden ?? []);
  const sequences = order
    .filter((id) => !hiddenIds.has(id))
    .map((id, index) => ({ ...built.get(id)!, number: String(index + 1).padStart(2, "0") }));
  return {
    year,
    title: custom?.title || `Mon année ${year} en voyages`,
    // Une photo ne part jamais dans la version à partager : ni l'image, ni le nom du voyage.
    cover: options.shared ? null : pickReviewCover(input.covers ?? [], custom),
    shared,
    partial,
    sequences,
    hidden: order.filter((id) => hiddenIds.has(id)),
    missing,
  };
}

function nightsBetween(from: string, to: string): number {
  let nights = 0;
  for (let d = from; d < to; d = addDays(d, 1)) nights++;
  return nights;
}
