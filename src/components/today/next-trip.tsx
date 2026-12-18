import type { Weather } from "@/domains/assistant/weather";
import { weatherAtHour } from "@/domains/assistant/weather";
import type { AppointmentTrains } from "@/domains/travel/trains";
import { describeDeparture, spokenTime } from "@/lib/today";
import { localTime } from "@/lib/time";

/**
 * Le trajet vers un rendez-vous, dans le ruban « Prochaine chose » (plan unique
 * 08) : départ, moyen et durée d'après le train qui arrive à temps (iRail), et
 * la météo à l'heure du départ (ou du rendez-vous, sans train). Composant
 * serveur, attendu sous un Suspense : les horaires de train ne retardent pas la
 * page. Rien quand rien n'est connu ; jamais une durée à pied ou en voiture
 * devinée.
 */
export async function NextTrip({
  eventId,
  start,
  appointments,
  weather,
}: {
  eventId: string;
  start: string;
  appointments: Promise<AppointmentTrains[]> | null;
  weather: Weather | null;
}) {
  const list = appointments ? await appointments.catch(() => []) : [];
  const train = list.find((a) => a.eventId === eventId && !a.unavailable && a.trips.length)?.trips.at(-1);
  const departure = train ? describeDeparture(train) : null;
  const at = departure?.leaveAt ?? new Date(start);
  const sky = weather ? weatherAtHour(weather, localTime(at)) : null;
  const parts = [departure?.text, sky ? `${departure ? "au départ" : `à ${spokenTime(at)}`} : ${sky}` : null].filter(Boolean);
  if (!parts.length) return null;
  return <>{parts.join(" · ")}</>;
}
