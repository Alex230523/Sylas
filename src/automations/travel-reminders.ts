import type { Pool, PoolClient } from "../lib/db";
import { withTransaction } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { emitEvent } from "../lib/events/events";
import { notify } from "../lib/notifications/notifications";
import { travelNetwork } from "../domains/travel/network";
import { atlasBacklog, claimReminder, tripsJustEnded, tripsLeavingSoon, usesPinTraveler } from "../domains/travel/reminders";

/**
 * Automatisations de l'atlas (lot 8 ; catalogue : catalog.ts ; câblage :
 * builtin.ts). Rien ne part chez Claude, rien ne sort de SYLAS : aucun message
 * n'est envoyé à qui que ce soit, ce sont des notifications pour Alex.
 *
 * Une notification peut s'afficher sur l'écran verrouillé de l'iPhone : elle
 * ne porte ni titre de voyage, ni nom de lieu, ni nom de personne — des
 * nombres et un lien vers la page qui dit le reste.
 *
 * - « Export déposé par le Mac » : un dépôt du dossier surveillé attend ;
 * - « Avant un départ » : dans la semaine qui précède, si des personnes du
 *   carnet vivent dans un pays du voyage, le dire une fois ;
 * - « Après un retour » : dans la semaine qui suit, rappeler d'exporter depuis
 *   Pin Traveler (seulement si Alex s'en sert), une fois ;
 * - « Atlas à relire » : une fois par mois au plus, les lieux « à confirmer »
 *   et les dépôts qui attendent depuis plus de trois jours.
 */
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Dans la transaction du moteur : pas d'appel réseau. */
export async function depositReceived(client: PoolClient, actor: Actor, dryRun: boolean): Promise<boolean> {
  if (dryRun) return true;
  await notify(client, {
    level: "info",
    title: "Un export Pin Traveler attend ta validation",
    body: "Déposé par le Mac. Rien n'est importé tant que tu ne l'as pas relu : Voyages › Sources et imports.",
    source: actor,
    href: "/voyages/imports#dossier-surveille",
  });
  return true;
}

export async function departureReminders(pool: Pool, actor: Actor, today: string, dryRun: boolean) {
  const trips = await tripsLeavingSoon(pool, today);
  const details: string[] = [];
  const notified: string[] = [];
  if (!trips.length) return { details, notified };
  // Carnet éteint : le réseau est vide, rien n'est lu.
  const residents = (await travelNetwork(pool, today)).links.filter((l) => l.kind === "residence");
  for (const trip of trips) {
    const people = new Set(residents.filter((l) => l.countryCode && trip.countries.includes(l.countryCode)).map((l) => l.personId)).size;
    // Personne sur la route : pas de rappel, et rien de retenu (une fiche ajoutée demain comptera).
    if (!people) continue;
    details.push(`${trip.title} (${trip.startsOn}) : ${plural(people, "personne", "personnes")}`);
    if (dryRun) continue;
    const done = await withTransaction(pool, async (client) => {
      if (!(await claimReminder(client, "before_departure", trip.id))) return false;
      await notify(client, {
        level: "info",
        title: "Tu pars bientôt",
        body: `${plural(people, "personne de ton carnet vit", "personnes de ton carnet vivent")} dans un pays de ce voyage. Rien n'est envoyé : à toi de voir.`,
        source: actor,
        href: trip.countries.length === 1 ? `/voyages/reseau?lien=residence&pays=${trip.countries[0]}` : "/voyages/reseau?lien=residence",
        itemId: trip.id,
      });
      await emitEvent(client, { type: "travel.reminder_sent", actor, itemId: trip.id, payload: { kind: "before_departure" } });
      return true;
    });
    if (done) notified.push(trip.id);
  }
  return { details, notified };
}

export async function returnReminders(pool: Pool, actor: Actor, today: string, dryRun: boolean) {
  const details: string[] = [];
  const notified: string[] = [];
  if (!(await usesPinTraveler(pool))) return { details, notified, unused: true };
  for (const trip of await tripsJustEnded(pool, today)) {
    details.push(`${trip.title} (fini le ${trip.endsOn})`);
    if (dryRun) continue;
    const done = await withTransaction(pool, async (client) => {
      if (!(await claimReminder(client, "after_return", trip.id))) return false;
      await notify(client, {
        level: "info",
        title: "De retour de voyage",
        body: "Pour mettre ta carte à jour : exporte depuis Pin Traveler, puis dépose les fichiers dans ton dossier iCloud ou dans Voyages › Sources et imports.",
        source: actor,
        href: "/voyages/imports",
        itemId: trip.id,
      });
      await emitEvent(client, { type: "travel.reminder_sent", actor, itemId: trip.id, payload: { kind: "after_return" } });
      return true;
    });
    if (done) notified.push(trip.id);
  }
  return { details, notified, unused: false };
}

export async function backlogReminder(pool: Pool, actor: Actor, today: string, dryRun: boolean) {
  const backlog = await atlasBacklog(pool);
  const parts = [
    backlog.toConfirm ? plural(backlog.toConfirm, "lieu à confirmer", "lieux à confirmer") : "",
    backlog.staleDeposits ? plural(backlog.staleDeposits, "export du Mac qui attend", "exports du Mac qui attendent") : "",
  ].filter(Boolean);
  if (!parts.length || dryRun) return { parts, notified: false };
  const notified = await withTransaction(pool, async (client) => {
    if (!(await claimReminder(client, "to_confirm", today.slice(0, 7)))) return false;
    await notify(client, {
      level: "info",
      title: "Ton atlas a des points en attente",
      body: `${parts.join(", ")}. Un lieu à confirmer ne compte dans aucun chiffre.`,
      source: actor,
      href: backlog.staleDeposits ? "/voyages/imports#dossier-surveille" : "/voyages/lieux",
    });
    await emitEvent(client, { type: "travel.reminder_sent", actor, payload: { kind: "to_confirm" } });
    return true;
  });
  return { parts, notified };
}
