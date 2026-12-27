import type { Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { isModuleEnabled } from "../../lib/modules/settings";
import { addDays, startOfLocalDay } from "../../lib/time";
import type { Sport } from "../sport/format";
import type { TrackPoint } from "../sport/tracks";
import { readTrack } from "../sport/treks";
import { haversineKm } from "./geo";
import type { SportPart } from "./sport-totals";

/**
 * Atlas, lot 16 : ce que les autres modules savent d'un voyage.
 *
 * - Le sport pendant le voyage : les séances faites entre le premier et le
 *   dernier jour, rapprochées par les DATES. Rien n'est écrit.
 * - Sur place ou non (décision d'Alex du 26/12/2026) : sur la fiche d'un
 *   voyage seulement, la trace d'une séance est déchiffrée le temps de la
 *   comparer aux étapes du voyage. Il n'en sort qu'un verdict (« sur place,
 *   près de telle étape », « hors des étapes », « on ne sait pas ») et une
 *   distance arrondie au kilomètre : aucune coordonnée, rien de gardé, rien
 *   de journalisé. Sans trace (salle, séance saisie à la main) ou sans étape
 *   située : on ne sait pas, et on le dit. Les statistiques et le bilan
 *   restent rapprochés par les dates seules.
 * - Les sources d'un voyage : pour chacune, si elle a servi, si elle est
 *   disponible, éteinte ou pas branchée, et où la régler. Chaque source est un
 *   branchement qui existe déjà ; ce fichier n'en ajoute aucun.
 *
 * L'accès aux Voyages ne donne aucun droit sur les autres modules : module
 * Sport éteint, aucune séance n'est lue ; jamais de fréquence cardiaque ni de
 * calories (santé) ; rien de tout cela ne va à l'assistant.
 */
/** Une séance compte « sur place » si sa trace passe à moins de tant de kilomètres d'une étape située. */
export const SPORT_PLACE_KM = 25;
/** Pas plus de tant de traces déchiffrées pour une fiche de voyage ; au-delà : « on ne sait pas ». */
export const SPORT_TRACKS_READ = 100;

export type WorkoutPlace =
  /** La trace passe près d'une étape : laquelle, et à combien (kilomètres entiers). */
  | { state: "on_site"; stop: string; km: number }
  /** La trace ne passe près d'aucune étape située. */
  | { state: "elsewhere" }
  /** Pas de trace, trace illisible, ou aucune étape située. */
  | { state: "unknown" };

type LocatedStop = { name: string; latitude: number; longitude: number };

/** Pur : le verdict d'une trace face aux étapes situées. La distance est la plus courte d'un point de la trace à une étape. */
export function workoutPlace(track: readonly Pick<TrackPoint, "lat" | "lon">[] | null, stops: readonly LocatedStop[]): WorkoutPlace {
  if (!track?.length || !stops.length) return { state: "unknown" };
  let best: { stop: string; km: number } | null = null;
  for (const stop of stops)
    for (const point of track) {
      const km = haversineKm({ latitude: point.lat, longitude: point.lon }, stop);
      if (!best || km < best.km) best = { stop: stop.name, km };
    }
  return best && best.km <= SPORT_PLACE_KM ? { state: "on_site", stop: best.stop, km: Math.round(best.km) } : { state: "elsewhere" };
}

export type TripWorkout = {
  id: string;
  /** Jour de la séance, à l'heure de Bruxelles. */
  day: string;
  sport: Sport;
  title: string;
  durationSeconds: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
  indoor: boolean | null;
  hasTrack: boolean;
  /** Sur place ou non ; absent quand la question n'a pas été posée (pas de clé, pas d'étapes données). */
  place?: WorkoutPlace;
};
export type SportTotals = {
  count: number;
  days: number;
  durationSeconds: number;
  distanceM: number;
  elevationGainM: number;
  outdoor: number;
  /** Séances dont la trace passe près d'une étape ; null quand la question n'a pas été posée. */
  onSite: number | null;
};
export type TripSport =
  | { state: "off" }
  /** Voyage sans dates, ou pas encore commencé : il n'y a rien à rapprocher. */
  | { state: "not_started" }
  | { state: "ready"; from: string; to: string; workouts: TripWorkout[]; totals: SportTotals };

export function sportTotals(workouts: readonly TripWorkout[]): SportTotals {
  return {
    count: workouts.length,
    days: new Set(workouts.map((w) => w.day)).size,
    durationSeconds: workouts.reduce((n, w) => n + (w.durationSeconds ?? 0), 0),
    distanceM: workouts.reduce((n, w) => n + (w.distanceM ?? 0), 0),
    elevationGainM: workouts.reduce((n, w) => n + (w.elevationGainM ?? 0), 0),
    outdoor: workouts.filter((w) => w.indoor === false || w.hasTrack).length,
    onSite: workouts.some((w) => w.place) ? workouts.filter((w) => w.place?.state === "on_site").length : null,
  };
}

/**
 * Les séances de tous les voyages commencés, par voyage, en une lecture. `null` : module Sport éteint
 * (aucune séance n'est lue). Mêmes bornes que `tripSport` : du premier au dernier jour, à l'heure de Bruxelles,
 * sans dépasser aujourd'hui. Des nombres seulement : ni titre, ni trace.
 */
export async function allTripsSport(db: Queryable, today: string): Promise<Record<string, SportPart[]> | null> {
  if (!(await isModuleEnabled(db, "sport"))) return null;
  const rows = await db.query<{
    trip_id: string;
    id: string;
    day: string;
    duration_seconds: number | null;
    distance_m: number | null;
    elevation_gain_m: number | null;
  }>(
    `SELECT t.item_id::text AS trip_id, w.item_id::text AS id, to_char(w.started_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day,
            w.duration_seconds, w.distance_m, w.elevation_gain_m
       FROM trips t
       JOIN items ti ON ti.id = t.item_id AND ti.archived_at IS NULL
       JOIN workouts w ON w.status = 'done'
        AND w.started_at >= (t.starts_on::timestamp AT TIME ZONE 'Europe/Brussels')
        AND w.started_at < ((LEAST(t.ends_on, $1::date) + 1)::timestamp AT TIME ZONE 'Europe/Brussels')
       JOIN items wi ON wi.id = w.item_id AND wi.archived_at IS NULL
      WHERE t.starts_on IS NOT NULL AND t.ends_on IS NOT NULL AND t.starts_on <= $1::date
      ORDER BY t.item_id, w.started_at, w.item_id`,
    [today],
  );
  const out: Record<string, SportPart[]> = {};
  for (const r of rows.rows)
    (out[r.trip_id] ??= []).push({
      id: r.id,
      day: r.day,
      durationSeconds: r.duration_seconds,
      distanceM: r.distance_m,
      elevationGainM: r.elevation_gain_m,
    });
  return out;
}

export async function tripSport(
  db: Queryable,
  trip: { id: string; startsOn: string | null; endsOn: string | null },
  today: string,
  /** Pour dire « sur place » : la clé qui déchiffre les traces, et les étapes du voyage. Absent : par les dates seulement. */
  where?: { keyring: Keyring; stops: readonly { name: string; latitude: number | null; longitude: number | null }[] },
): Promise<TripSport> {
  if (!(await isModuleEnabled(db, "sport"))) return { state: "off" };
  if (!trip.startsOn || !trip.endsOn || trip.startsOn > today) return { state: "not_started" };
  const to = trip.endsOn < today ? trip.endsOn : today;
  const rows = await db.query<{
    id: string;
    day: string;
    sport: Sport;
    title: string;
    duration_seconds: number | null;
    distance_m: number | null;
    elevation_gain_m: number | null;
    indoor: boolean | null;
    has_track: boolean;
  }>(
    `SELECT w.item_id::text AS id, to_char(w.started_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day, w.sport, i.title,
            w.duration_seconds, w.distance_m, w.elevation_gain_m, w.indoor,
            EXISTS (SELECT 1 FROM workout_tracks t WHERE t.workout_item_id = w.item_id) AS has_track
       FROM workouts w JOIN items i ON i.id = w.item_id
      WHERE i.archived_at IS NULL AND w.status = 'done' AND w.started_at >= $1 AND w.started_at < $2
      ORDER BY w.started_at, w.item_id
      LIMIT 200`,
    [startOfLocalDay(trip.startsOn), startOfLocalDay(addDays(to, 1))],
  );
  const workouts = rows.rows.map((r): TripWorkout => ({
    id: r.id,
    day: r.day,
    sport: r.sport,
    title: r.title,
    durationSeconds: r.duration_seconds,
    distanceM: r.distance_m,
    elevationGainM: r.elevation_gain_m,
    indoor: r.indoor,
    hasTrack: r.has_track,
  }));
  if (where) {
    const stops = where.stops.flatMap((s) =>
      s.latitude !== null && s.longitude !== null ? [{ name: s.name, latitude: s.latitude, longitude: s.longitude }] : [],
    );
    let read = 0;
    for (const workout of workouts) {
      if (!workout.hasTrack || !stops.length || read >= SPORT_TRACKS_READ) {
        workout.place = { state: "unknown" };
        continue;
      }
      read++;
      // Une trace illisible (clé changée, donnée abîmée) ne casse pas la fiche : on ne sait pas, c'est tout.
      const track = await readTrack(db, where.keyring, workout.id).catch(() => null);
      workout.place = workoutPlace(track, stops);
    }
  }
  return { state: "ready", from: trip.startsOn, to, workouts, totals: sportTotals(workouts) };
}

/** used : a servi à ce voyage ; ready : disponible, rien pour ce voyage ; off : module éteint ; missing : pas branché. */
export type SourceState = "used" | "ready" | "off" | "missing";
export type TripSource = {
  id: "pin_traveler" | "immich" | "tickets" | "finances" | "sport" | "contacts" | "mail";
  label: string;
  state: SourceState;
  detail: string;
  /** Où régler ou brancher la source ; absent quand il n'y a rien à faire. */
  href?: string;
};
export const SOURCE_STATE_LABELS: Record<SourceState, string> = {
  used: "Utilisée",
  ready: "Disponible",
  off: "Éteinte",
  missing: "Pas branchée",
};

export type TripSourceFacts = {
  imported: boolean;
  immich: { connected: boolean; enabled: boolean };
  photos: number;
  modules: { finances: boolean; sport: boolean; crm: boolean; hallOfFame: boolean; mails: boolean };
  tickets: number;
  /** Billets de ce voyage rangés depuis un mail de réservation. */
  mailTickets: number;
  linkedExpenses: number;
  suggestedExpenses: number;
  workouts: number | null;
  companions: number;
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const MODULES = "/reglages/modules";

/** Les sources d'un voyage, dans un ordre fixe. Pur : la page lui donne ce qu'elle a déjà lu. */
export function tripSources(f: TripSourceFacts): TripSource[] {
  const moduleOff = (name: string): Pick<TripSource, "state" | "detail" | "href"> => ({
    state: "off",
    detail: `Module ${name} éteint dans les réglages.`,
    href: MODULES,
  });
  return [
    {
      id: "pin_traveler",
      label: "Pin Traveler",
      ...(f.imported
        ? { state: "used" as const, detail: "Ce voyage vient d'un export importé." }
        : { state: "ready" as const, detail: "Ce voyage ne vient pas d'un export.", href: "/voyages/imports" }),
    },
    {
      id: "immich",
      label: "Photos (Immich)",
      ...(!f.immich.connected
        ? { state: "missing" as const, detail: "Immich n'est pas branché : pas de photos ni de couverture.", href: "/reglages/photos" }
        : !f.immich.enabled
          ? { state: "off" as const, detail: "Le branchement à Immich est suspendu.", href: "/reglages/photos" }
          : f.photos > 0
            ? { state: "used" as const, detail: `${plural(f.photos, "photo rattachée", "photos rattachées")} par leurs dates.` }
            : { state: "ready" as const, detail: "Aucune photo rattachée à ce voyage." }),
    },
    {
      id: "tickets",
      label: "Billets et réservations",
      ...(!f.modules.hallOfFame
        ? moduleOff("Hall of Fame")
        : f.tickets > 0
          ? { state: "used" as const, detail: `${plural(f.tickets, "billet rangé", "billets rangés")} dans ce voyage.` }
          : { state: "ready" as const, detail: "Aucun billet rangé dans ce voyage." }),
    },
    {
      id: "finances",
      label: "Dépenses (Finances)",
      ...(!f.modules.finances
        ? moduleOff("Finances")
        : f.linkedExpenses > 0
          ? {
              state: "used" as const,
              detail: `${plural(f.linkedExpenses, "dépense reliée", "dépenses reliées")} par toi${f.suggestedExpenses ? `, ${f.suggestedExpenses} à relier ?` : "."}`,
            }
          : {
              state: "ready" as const,
              detail: f.suggestedExpenses
                ? `Aucune dépense reliée ; ${plural(f.suggestedExpenses, "dépense faite", "dépenses faites")} pendant le voyage, à relier ?`
                : "Aucune dépense reliée à ce voyage.",
            }),
    },
    {
      id: "sport",
      label: "Sport",
      ...(!f.modules.sport
        ? { ...moduleOff("Sport"), detail: "Module Sport éteint : aucune séance n'est lue." }
        : f.workouts
          ? {
              state: "used" as const,
              detail: `${plural(f.workouts, "séance", "séances")} pendant les dates du voyage (rapprochées par les dates).`,
            }
          : {
              state: "ready" as const,
              detail: f.workouts === null ? "Rien à rapprocher avant le départ." : "Aucune séance pendant le voyage.",
            }),
    },
    {
      id: "contacts",
      label: "Contacts",
      ...(!f.modules.crm
        ? moduleOff("Contacts")
        : f.companions > 0
          ? { state: "used" as const, detail: `${plural(f.companions, "accompagnant noté", "accompagnants notés")}.` }
          : { state: "ready" as const, detail: "Aucun accompagnant noté." }),
    },
    {
      id: "mail",
      label: "Mails",
      ...(!f.modules.mails
        ? moduleOff("Mails")
        : !f.modules.hallOfFame
          ? {
              state: "off" as const,
              detail: "Les réservations lues dans les mails se rangent dans le Hall of Fame, qui est éteint.",
              href: MODULES,
            }
          : f.mailTickets > 0
            ? { state: "used" as const, detail: `${plural(f.mailTickets, "billet venu", "billets venus")} d'un mail de réservation.` }
            : { state: "ready" as const, detail: "Une réservation reçue par mail est proposée au rangement ; aucune pour ce voyage." }),
    },
  ];
}

/** Ce voyage vient-il d'un export Pin Traveler ? */
export async function tripImported(db: Queryable, tripId: string): Promise<boolean> {
  return Boolean((await db.query(`SELECT 1 FROM travel_import_refs WHERE entity = 'trip' AND entity_id = $1 LIMIT 1`, [tripId])).rowCount);
}
