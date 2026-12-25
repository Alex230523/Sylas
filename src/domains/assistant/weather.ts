import { z } from "zod";

/**
 * Météo du briefing du matin et du cockpit (lot 2), par Open-Meteo : gratuit,
 * sans clé ni compte, données du service météo national. SYLAS n'envoie que
 * des coordonnées arrondies au centième (environ 1 km), jamais rien d'autre.
 *
 * La météo n'est jamais indispensable : une panne ou une lenteur (plus de
 * 3 secondes) donne `null` et le briefing s'écrit sans elle. Une réponse est
 * gardée 30 minutes en mémoire (5 minutes pour un échec), pour ne pas
 * interroger le service à chaque affichage du cockpit.
 */
export type WeatherPlace = { label: string; latitude: number; longitude: number };

export type Weather = {
  place: string;
  current: { temperature: number; code: number; description: string; windKmh: number | null };
  today: { min: number; max: number; code: number; description: string; precipitationChance: number | null };
  /** Heure par heure (heure de Bruxelles), pour la météo d'un trajet (plan unique 08) ; absent d'une réponse sans prévision horaire. */
  hours?: WeatherHour[];
  fetchedAt: Date;
};

export type WeatherHour = { hour: string; temperature: number; code: number; description: string; precipitationChance: number | null };

const responseSchema = z.object({
  current: z.object({
    temperature_2m: z.number(),
    weather_code: z.number().int(),
    wind_speed_10m: z.number().nullable().optional(),
  }),
  hourly: z
    .object({
      time: z.array(z.string()),
      temperature_2m: z.array(z.number()),
      weather_code: z.array(z.number().int()),
      precipitation_probability: z.array(z.number().nullable()).optional(),
    })
    .optional(),
  daily: z.object({
    weather_code: z.array(z.number().int()).min(1),
    temperature_2m_max: z.array(z.number()).min(1),
    temperature_2m_min: z.array(z.number()).min(1),
    precipitation_probability_max: z.array(z.number().nullable()).optional(),
  }),
});

const SUCCESS_TTL_MS = 30 * 60_000;
const FAILURE_TTL_MS = 5 * 60_000;
const TIMEOUT_MS = 3_000;
/** Au-delà, une météo périmée ne s'affiche plus : on attend la nouvelle. */
const STALE_OK_MS = 3 * 60 * 60_000;
const refreshing = new Set<string>();
const cache = new Map<string, { at: number; value: Weather | null }>();

/** Codes météo de l'OMM utilisés par Open-Meteo, en français. */
export function describeWeatherCode(code: number): string {
  if (code === 0) return "ciel dégagé";
  if (code === 1) return "plutôt dégagé";
  if (code === 2) return "partiellement nuageux";
  if (code === 3) return "couvert";
  if (code === 45 || code === 48) return "brouillard";
  if (code >= 51 && code <= 55) return "bruine";
  if (code === 56 || code === 57) return "bruine verglaçante";
  if (code >= 61 && code <= 65) return code === 65 ? "forte pluie" : "pluie";
  if (code === 66 || code === 67) return "pluie verglaçante";
  if (code >= 71 && code <= 77) return "neige";
  if (code >= 80 && code <= 82) return "averses";
  if (code === 85 || code === 86) return "averses de neige";
  if (code === 95) return "orages";
  if (code === 96 || code === 99) return "orages avec grêle";
  return "temps variable";
}

export type WeatherDeps = {
  baseUrl?: string;
  fetch?: typeof fetch;
  now?: () => Date;
  /** Rendre tout de suite une météo récente mais périmée, et la rafraîchir en arrière-plan (affichage d'une page). */
  staleWhileRefresh?: boolean;
};

export async function fetchWeather(place: WeatherPlace, deps: WeatherDeps = {}): Promise<Weather | null> {
  const now = deps.now?.() ?? new Date();
  const latitude = Math.round(place.latitude * 100) / 100;
  const longitude = Math.round(place.longitude * 100) / 100;
  const key = `${deps.baseUrl ?? ""}|${latitude}|${longitude}`;
  const cached = cache.get(key);
  if (cached && now.getTime() - cached.at < (cached.value ? SUCCESS_TTL_MS : FAILURE_TTL_MS)) {
    return cached.value ? { ...cached.value, place: place.label } : null;
  }
  // Pour une page : une météo de moins de trois heures s'affiche tout de suite, et se rafraîchit derrière. Avant,
  // toutes les trente minutes, la page Aujourd'hui attendait Open-Meteo (jusqu'à 3 s) avant de s'afficher.
  if (deps.staleWhileRefresh && cached?.value && now.getTime() - cached.at < STALE_OK_MS) {
    if (!refreshing.has(key)) {
      refreshing.add(key);
      void fetchWeather(place, { ...deps, staleWhileRefresh: false })
        .catch(() => null)
        .finally(() => refreshing.delete(key));
    }
    return { ...cached.value, place: place.label };
  }
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "temperature_2m,weather_code,wind_speed_10m",
    hourly: "temperature_2m,precipitation_probability,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "Europe/Brussels",
    forecast_days: "1",
  });
  let value: Weather | null = null;
  try {
    const response = await (deps.fetch ?? fetch)(`${deps.baseUrl ?? "https://api.open-meteo.com"}/v1/forecast?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/json" },
    });
    if (response.ok) {
      const data = responseSchema.parse(await response.json());
      value = {
        place: place.label,
        current: {
          temperature: data.current.temperature_2m,
          code: data.current.weather_code,
          description: describeWeatherCode(data.current.weather_code),
          windKmh: data.current.wind_speed_10m ?? null,
        },
        today: {
          min: data.daily.temperature_2m_min[0]!,
          max: data.daily.temperature_2m_max[0]!,
          code: data.daily.weather_code[0]!,
          description: describeWeatherCode(data.daily.weather_code[0]!),
          precipitationChance: data.daily.precipitation_probability_max?.[0] ?? null,
        },
        hours: hoursOf(data.hourly),
        fetchedAt: now,
      };
    }
  } catch {
    // Panne, délai dépassé ou réponse inattendue : le briefing s'écrit sans météo.
    value = null;
  }
  cache.set(key, { at: now.getTime(), value });
  return value;
}

/** « Bruxelles : 7 °C, couvert. Aujourd'hui de 3 à 9 °C, pluie (risque 80 %). » */
export function weatherSentence(weather: Weather): string {
  const round = (n: number) => Math.round(n);
  const rain =
    weather.today.precipitationChance === null ? "" : ` (risque de précipitations ${round(weather.today.precipitationChance)} %)`;
  return `${weather.place} : ${round(weather.current.temperature)} °C, ${weather.current.description}. Aujourd'hui de ${round(weather.today.min)} à ${round(weather.today.max)} °C, ${weather.today.description}${rain}.`;
}

function hoursOf(hourly: z.infer<typeof responseSchema>["hourly"]): WeatherHour[] | undefined {
  if (!hourly) return undefined;
  const hours: WeatherHour[] = [];
  hourly.time.forEach((time, i) => {
    const temperature = hourly.temperature_2m[i];
    const code = hourly.weather_code[i];
    // « 2026-12-18T16:00 » : déjà à l'heure de Bruxelles (paramètre timezone).
    const hour = /T(\d{2}):\d{2}$/.exec(time)?.[1];
    if (temperature === undefined || code === undefined || !hour) return;
    hours.push({
      hour: `${hour}:00`,
      temperature,
      code,
      description: describeWeatherCode(code),
      precipitationChance: hourly.precipitation_probability?.[i] ?? null,
    });
  });
  return hours.length ? hours : undefined;
}

/**
 * La météo à une heure de la journée (« 16:40 » → l'heure de 16 h) : « 9 °C, pluie, risque 70 % ».
 * `null` sans prévision horaire pour cette heure : on n'invente rien.
 */
export function weatherAtHour(weather: Weather, time: string): string | null {
  const hour = weather.hours?.find((h) => h.hour === `${time.slice(0, 2)}:00`);
  if (!hour) return null;
  const rain =
    hour.precipitationChance === null || hour.precipitationChance < 20 ? "" : `, risque ${Math.round(hour.precipitationChance)} %`;
  return `${Math.round(hour.temperature)} °C, ${hour.description}${rain}`;
}

/** Vide le cache (tests, changement de lieu dans Réglages › IA). */
export function clearWeatherCache(): void {
  cache.clear();
}
