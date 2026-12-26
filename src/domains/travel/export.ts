import { getMapColors } from "./map-colors";
import { DEFAULT_MAP_COLORS, type MapColors } from "./map-palette";
import { mapSvg, type SvgFrame } from "./map-svg";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import { countryName } from "./countries";
import { PLACE_KIND_LABELS, type PlaceKind } from "./format";
import { whenLabel, WISH_PRIORITY_LABELS, type WishPriority, type WishSeason } from "./wish-compare";

/**
 * Exports ouverts de l'atlas : CSV, JSON, GeoJSON et KML. Les données d'Alex
 * sortent de SYLAS dans des formats que d'autres outils relisent.
 *
 * - Le GPX est réservé aux traces réelles : SYLAS n'en enregistre pas, il
 *   n'est donc pas proposé (une liaison estimée ne se déguise pas en trace).
 * - Les liaisons entre étapes sont marquées « estimées » dans chaque format.
 * - Une cellule CSV qui commencerait par =, +, - ou @ est neutralisée : un
 *   tableur ne l'exécute pas comme une formule.
 * - La version expurgée (`shared`) ne garde que les lieux visités, arrondit
 *   les positions au centième de degré (environ un kilomètre) et retire
 *   notes, alias, distance au domicile et provenance.
 */
export const EXPORT_FORMATS = ["csv", "csv-voyages", "json", "geojson", "kml", "svg"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export type ExportPlace = {
  id: string;
  name: string;
  kind: PlaceKind;
  city: string | null;
  region: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  status: "visited" | "confirmed" | "planned" | "to_confirm" | "wishlist";
  firstVisitedOn: string | null;
  lastVisitedOn: string | null;
  source: string;
  alias: string | null;
  description: string | null;
  distanceFromHomeM: number | null;
  /** Ce qu'Alex pense du lieu et ce qu'il en projette : jamais dans la version à partager. */
  favorite?: boolean;
  rating?: number | null;
  wish?: ExportWish | null;
};
export type ExportWish = {
  priority: number | null;
  season: string | null;
  year: number | null;
  days: number | null;
  budgetCents: number | null;
  savedCents: number | null;
};
export type ExportStop = { placeId: string; name: string; arriveOn: string | null; leaveOn: string | null; notes: string | null };
export type ExportTrip = {
  id: string;
  title: string;
  destination: string | null;
  startsOn: string | null;
  endsOn: string | null;
  stops: ExportStop[];
};
export type ExportData = { places: ExportPlace[]; trips: ExportTrip[] };
export type ExportFile = { fileName: string; contentType: string; body: string; places: number; trips: number };

const STATUS_LABELS: Record<ExportPlace["status"], string> = {
  visited: "visité",
  confirmed: "visité, sans date",
  planned: "prévu",
  to_confirm: "à confirmer",
  wishlist: "souhait",
};

/** Neutralise une valeur qu'un tableur lirait comme une formule, puis l'entoure de guillemets. */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

const csv = (header: string[], rows: (string | number | null)[][]) =>
  `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
const xml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const round = (value: number, digits: number) => Number(value.toFixed(digits));
/** Centimes → euros pour un tableur : un nombre, pas un texte avec son symbole. */
const euros = (cents: number | null | undefined) => (cents === null || cents === undefined ? null : cents / 100);

/** La version expurgée : lieux visités seulement, positions arrondies, ni note ni provenance. Pur. */
export function redact(data: ExportData): ExportData {
  const places = data.places
    .filter((p) => p.status === "visited" || p.status === "confirmed")
    .map((p) => ({
      ...p,
      latitude: p.latitude === null ? null : round(p.latitude, 2),
      longitude: p.longitude === null ? null : round(p.longitude, 2),
      alias: null,
      description: null,
      distanceFromHomeM: null,
      source: "",
      favorite: undefined,
      rating: undefined,
      wish: undefined,
    }));
  const kept = new Set(places.map((p) => p.id));
  return {
    places,
    trips: data.trips
      .filter((t) => t.startsOn)
      .map((t) => ({ ...t, stops: t.stops.filter((stop) => kept.has(stop.placeId)).map((stop) => ({ ...stop, notes: null })) })),
  };
}

/** Les étapes situées d'un voyage, dans l'ordre : de quoi tracer une liaison estimée. */
function route(trip: ExportTrip, places: ReadonlyMap<string, ExportPlace>): [number, number][] {
  const points: [number, number][] = [];
  for (const stop of trip.stops) {
    const place = places.get(stop.placeId);
    if (!place || place.latitude === null || place.longitude === null) continue;
    const last = points.at(-1);
    if (!last || last[0] !== place.longitude || last[1] !== place.latitude) points.push([place.longitude, place.latitude]);
  }
  return points;
}

/** Pour la carte en image : une année seulement, le cadrage, les couleurs choisies par Alex. */
export type ImageOptions = { year?: number | null; frame?: SvgFrame; colors?: MapColors };

const yearOf = (day: string | null) => (day ? Number(day.slice(0, 4)) : null);

export function buildExport(
  data: ExportData,
  format: ExportFormat,
  options: { shared?: boolean; today: string; image?: ImageOptions },
): ExportFile {
  const shared = options.shared === true;
  const { places, trips } = shared ? redact(data) : data;
  const byId = new Map(places.map((p) => [p.id, p]));
  const stem = `sylas-voyages-${options.today}${shared ? "-partage" : ""}`;
  const counts = { places: places.length, trips: trips.length };

  if (format === "csv") {
    const header = [
      "Nom",
      "Sorte",
      "Ville",
      "Région",
      "Pays",
      "Code pays",
      "Latitude",
      "Longitude",
      "Statut",
      "Première visite",
      "Dernière visite",
    ];
    const rows = places.map((p) => [
      p.name,
      PLACE_KIND_LABELS[p.kind],
      p.city,
      p.region,
      p.countryCode ? countryName(p.countryCode) : null,
      p.countryCode,
      p.latitude,
      p.longitude,
      STATUS_LABELS[p.status],
      p.firstVisitedOn,
      p.lastVisitedOn,
      ...(shared
        ? []
        : [
            p.source,
            p.alias,
            p.description,
            p.distanceFromHomeM,
            p.favorite ? "oui" : null,
            p.rating ?? null,
            p.wish?.priority ? WISH_PRIORITY_LABELS[p.wish.priority as WishPriority] : null,
            p.wish ? whenLabel({ season: p.wish.season as WishSeason | null, year: p.wish.year }) : null,
            p.wish?.days ?? null,
            euros(p.wish?.budgetCents),
            euros(p.wish?.savedCents),
          ]),
    ]);
    return {
      ...counts,
      fileName: `${stem}-lieux.csv`,
      contentType: "text/csv; charset=utf-8",
      body: csv(
        shared
          ? header
          : [
              ...header,
              "Source",
              "Alias",
              "Description",
              "Distance au domicile indiquée par la source (m)",
              "Favori",
              "Note (sur 5)",
              "Souhait : priorité",
              "Souhait : quand",
              "Souhait : jours",
              "Souhait : budget (€)",
              "Souhait : mis de côté (€)",
            ],
        rows,
      ),
    };
  }
  if (format === "csv-voyages") {
    const rows = trips.flatMap((t) =>
      (t.stops.length ? t.stops : [null]).map((stop, index) => [
        t.title,
        t.startsOn,
        t.endsOn,
        stop ? index + 1 : null,
        stop?.name ?? null,
        stop?.arriveOn ?? null,
        stop?.leaveOn ?? null,
        ...(shared ? [] : [stop?.notes ?? null]),
      ]),
    );
    const header = ["Voyage", "Début", "Fin", "Étape", "Lieu", "Arrivée", "Départ"];
    return {
      ...counts,
      fileName: `${stem}-voyages.csv`,
      contentType: "text/csv; charset=utf-8",
      body: csv(shared ? header : [...header, "Notes"], rows),
    };
  }
  if (format === "json") {
    return {
      ...counts,
      fileName: `${stem}.json`,
      contentType: "application/json; charset=utf-8",
      body: `${JSON.stringify({ format: "sylas-voyages", version: 1, exportedOn: options.today, redacted: shared, places, trips }, null, 2)}\n`,
    };
  }
  if (format === "geojson") {
    const features = [
      ...places
        .filter((p) => p.latitude !== null && p.longitude !== null)
        .map((p) => ({
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: [p.longitude!, p.latitude!] },
          properties: {
            name: p.name,
            kind: p.kind,
            countryCode: p.countryCode,
            status: p.status,
            firstVisitedOn: p.firstVisitedOn,
            lastVisitedOn: p.lastVisitedOn,
          },
        })),
      ...trips
        .map((t) => ({ trip: t, line: route(t, byId) }))
        .filter(({ line }) => line.length >= 2)
        .map(({ trip, line }) => ({
          type: "Feature" as const,
          geometry: { type: "LineString" as const, coordinates: line },
          // Une liaison à vol d'oiseau entre étapes : jamais un trajet observé.
          properties: { name: trip.title, startsOn: trip.startsOn, endsOn: trip.endsOn, estimated: true },
        })),
    ];
    return {
      ...counts,
      fileName: `${stem}.geojson`,
      contentType: "application/geo+json; charset=utf-8",
      body: `${JSON.stringify({ type: "FeatureCollection", features })}\n`,
    };
  }
  if (format === "svg") {
    const year = options.image?.year ?? null;
    // Une année : les lieux dont la première ou la dernière visite datée y tombe, et les voyages qui la touchent.
    const shown = year === null ? places : places.filter((p) => yearOf(p.firstVisitedOn) === year || yearOf(p.lastVisitedOn) === year);
    const keptTrips = trips.filter(
      (t) =>
        t.startsOn &&
        t.startsOn <= options.today &&
        (year === null || yearOf(t.startsOn) === year || yearOf(t.endsOn ?? t.startsOn) === year),
    );
    const shownIds = new Map(shown.map((p) => [p.id, p]));
    const dated = shown
      .map((p) => p.firstVisitedOn)
      .filter((d): d is string => d !== null)
      .sort();
    const subtitle = [
      shared ? "Version à partager : lieux visités seulement, positions arrondies" : null,
      year === null && dated.length ? `visites datées de ${dated[0]!.slice(0, 4)} à ${dated.at(-1)!.slice(0, 4)}` : null,
      `${shown.length} lieu${shown.length > 1 ? "x" : ""}`,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      places: shown.length,
      trips: keptTrips.length,
      fileName: `${stem}${year === null ? "" : `-${year}`}-carte.svg`,
      contentType: "image/svg+xml; charset=utf-8",
      body: mapSvg({
        title: year === null ? "Mes voyages" : `Mes voyages en ${year}`,
        subtitle,
        places: shown,
        routes: keptTrips.map((t) => route(t, shownIds)).filter((line) => line.length >= 2),
        colors: options.image?.colors ?? DEFAULT_MAP_COLORS,
        frame: options.image?.frame ?? "world",
        footer: `Contours des pays : Natural Earth (domaine public), 1:110 000 000 — les très petits pays n'ont pas de contour. Liaisons estimées, à vol d'oiseau. SYLAS, ${options.today.slice(8, 10)}/${options.today.slice(5, 7)}/${options.today.slice(0, 4)}.`,
      }),
    };
  }
  const placemarks = places
    .filter((p) => p.latitude !== null && p.longitude !== null)
    .map(
      (p) =>
        `<Placemark><name>${xml(p.name)}</name><description>${xml(
          [STATUS_LABELS[p.status], p.countryCode ? countryName(p.countryCode) : null, p.firstVisitedOn].filter(Boolean).join(" · "),
        )}</description><Point><coordinates>${p.longitude},${p.latitude}</coordinates></Point></Placemark>`,
    );
  const lines = trips
    .map((t) => ({ trip: t, line: route(t, byId) }))
    .filter(({ line }) => line.length >= 2)
    .map(
      ({ trip, line }) =>
        `<Placemark><name>${xml(trip.title)}</name><description>Liaison estimée entre étapes, à vol d'oiseau</description><LineString><tessellate>1</tessellate><coordinates>${line
          .map(([lng, lat]) => `${lng},${lat}`)
          .join(" ")}</coordinates></LineString></Placemark>`,
    );
  return {
    ...counts,
    fileName: `${stem}.kml`,
    contentType: "application/vnd.google-earth.kml+xml; charset=utf-8",
    body: `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Voyages (SYLAS)</name><Folder><name>Lieux</name>${placemarks.join("")}</Folder><Folder><name>Voyages (liaisons estimées)</name>${lines.join("")}</Folder></Document></kml>\n`,
  };
}

export async function loadExportData(db: Queryable, today: string): Promise<ExportData> {
  const places = (
    await db.query<{
      id: string;
      name: string;
      kind: PlaceKind;
      city: string | null;
      region: string | null;
      country_code: string | null;
      latitude: number | null;
      longitude: number | null;
      first_visited_on: string | null;
      last_visited_on: string | null;
      presence: string | null;
      planned: boolean;
      source: string;
      favorite: boolean;
      rating: number | null;
      wish: {
        priority: number | null;
        season: string | null;
        year: number | null;
        days: number | null;
        budget: string | null;
        saved: string | null;
      } | null;
      fields: { alias?: string | null; description?: string | null; distanceFromHomeM?: number | null } | null;
    }>(
      `SELECT p.item_id::text AS id, i.title AS name, p.kind, p.city, p.region, p.country_code, p.latitude, p.longitude,
              p.first_visited_on::text, p.last_visited_on::text, p.presence, p.source,
              EXISTS (SELECT 1 FROM trip_stops s JOIN trips t ON t.item_id = s.trip_id JOIN items ti ON ti.id = t.item_id
                       WHERE s.place_id = p.item_id AND ti.archived_at IS NULL AND (t.ends_on IS NULL OR t.ends_on >= $1::date)) AS planned,
              p.favorite, p.rating,
              (SELECT jsonb_build_object('priority', w.priority, 'season', w.season, 'year', w.target_year, 'days', w.days,
                                         'budget', w.budget_cents::text, 'saved', w.saved_cents::text)
                 FROM travel_wishes w WHERE w.place_id = p.item_id) AS wish,
              (SELECT r.source_fields FROM travel_import_refs r WHERE r.entity = 'place' AND r.entity_id = p.item_id
                 AND r.outcome = 'created' ORDER BY r.id DESC LIMIT 1) AS fields
         FROM places p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL
        ORDER BY p.country_code NULLS LAST, i.title, p.item_id`,
      [today],
    )
  ).rows.map((r): ExportPlace => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    city: r.city,
    region: r.region,
    countryCode: r.country_code,
    latitude: r.latitude,
    longitude: r.longitude,
    status:
      r.first_visited_on && r.first_visited_on <= today
        ? "visited"
        : r.presence === "confirmed"
          ? "confirmed"
          : r.planned
            ? "planned"
            : r.presence === "wishlist"
              ? "wishlist"
              : "to_confirm",
    firstVisitedOn: r.first_visited_on,
    lastVisitedOn: r.last_visited_on,
    source: r.source,
    alias: r.fields?.alias ?? null,
    description: r.fields?.description ?? null,
    distanceFromHomeM: r.fields?.distanceFromHomeM ?? null,
    favorite: r.favorite,
    rating: r.rating,
    wish: r.wish && {
      priority: r.wish.priority,
      season: r.wish.season,
      year: r.wish.year,
      days: r.wish.days,
      budgetCents: r.wish.budget === null ? null : Number(r.wish.budget),
      savedCents: r.wish.saved === null ? null : Number(r.wish.saved),
    },
  }));
  const trips = (
    await db.query<ExportTrip>(
      `SELECT t.item_id::text AS id, i.title, t.destination, t.starts_on::text AS "startsOn", t.ends_on::text AS "endsOn",
              coalesce((SELECT jsonb_agg(jsonb_build_object('placeId', s.place_id, 'name', pi.title, 'arriveOn', s.arrive_on,
                                                            'leaveOn', s.leave_on, 'notes', s.notes) ORDER BY s.position, s.id)
                          FROM trip_stops s JOIN items pi ON pi.id = s.place_id
                         WHERE s.trip_id = t.item_id AND pi.archived_at IS NULL), '[]'::jsonb) AS stops
         FROM trips t JOIN items i ON i.id = t.item_id
        WHERE i.archived_at IS NULL
        ORDER BY t.starts_on NULLS LAST, i.title, t.item_id`,
    )
  ).rows;
  return { places, trips };
}

/** Le fichier d'export. Le journal d'audit note le format et des comptes, jamais un lieu. */
export async function exportAtlas(
  db: Queryable,
  input: { format: string; shared?: boolean; year?: string | null; frame?: string | null },
  actor: Actor,
  today = localDate(),
): Promise<ExportFile> {
  if (input.format === "gpx")
    throw new AppError("INVALID_INPUT", "le GPX est réservé aux traces réelles, et SYLAS n'en enregistre pas : choisis GeoJSON ou KML");
  if (!(EXPORT_FORMATS as readonly string[]).includes(input.format)) throw new AppError("INVALID_INPUT", "format d'export inconnu");
  let image: ImageOptions | undefined;
  if (input.format === "svg") {
    if (input.year && !/^(18[5-9]\d|19\d\d|2[01]\d\d)$/.test(input.year)) throw new AppError("INVALID_INPUT", "année invalide");
    if (input.frame && input.frame !== "monde" && input.frame !== "lieux")
      throw new AppError("INVALID_INPUT", "cadrage inconnu : monde ou lieux");
    image = {
      year: input.year ? Number(input.year) : null,
      frame: input.frame === "lieux" ? "places" : "world",
      colors: await getMapColors(db),
    };
  }
  const file = buildExport(await loadExportData(db, today), input.format as ExportFormat, { shared: input.shared, today, image });
  await audit(db, {
    actor,
    action: "travel.exported",
    details: { format: input.format, redacted: input.shared === true, places: file.places, trips: file.trips },
  });
  return file;
}
