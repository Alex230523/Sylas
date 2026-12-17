import { withTransaction, type Pool } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createItem } from "../../lib/items/items";
import { localDate } from "../../lib/time";
import { bucketStatusFromNotion, optionsFromNotion, type BucketDetails } from "../../domains/halloffame/bucket-format";
import { personalContextId } from "../../domains/travel/places";
import type { NotionClient, NotionPage } from "./client";
import { NOTION_SOURCE } from "./importer";
import { numberOf, optionNames, pageKey, property, textOf, titleOf } from "./knowledge";

/**
 * Import de la « Travel Bucket List » de Notion (base « Destinations ») dans
 * la bucket list de SYLAS (lot 16, suite du 16 décembre). Même méthode que
 * les autres imports (ADR 0016) : lecture seule, essai relisible, écriture en
 * une transaction, rejouable sans doublon (une page Notion = une ligne).
 *
 * Une destination « Visited » arrive cochée (sans date : Notion n'en a pas) ;
 * le reste garde son statut, son continent, son type, son budget, sa saison,
 * sa durée et le favori. Une valeur inconnue est signalée, jamais inventée.
 */
export type PlannedDestination = { externalId: string; title: string; details: BucketDetails };
export type BucketPlan = { destinations: PlannedDestination[]; unknown: string[] };

function checked(page: NotionPage, names: string[]): boolean {
  const prop = property(page, names, ["checkbox"]);
  return prop?.checkbox === true;
}

export function readDestinationPage(page: NotionPage, unknown: string[]): PlannedDestination | null {
  const title = titleOf(page).slice(0, 300).trim();
  if (!title) return null;
  const statusText = optionNames(property(page, ["Status", "Statut"]))[0] ?? null;
  const status = bucketStatusFromNotion(statusText);
  if (statusText && !status) unknown.push(`Statut : ${statusText}`);
  const budgets = optionNames(property(page, ["Budget"])).filter((b): b is "€" | "€€" | "€€€" => ["€", "€€", "€€€"].includes(b));
  const nights = numberOf(property(page, ["Nights", "Nuits"]));
  return {
    externalId: page.id,
    title,
    details: {
      status: status ?? "want",
      continents: optionsFromNotion("continents", optionNames(property(page, ["Continent", "Continents"])), unknown),
      tripTypes: optionsFromNotion("tripTypes", optionNames(property(page, ["Type"])), unknown),
      // Plusieurs budgets cochés : le plus élevé, pour ne pas sous-estimer.
      budget: budgets.sort((a, b) => b.length - a.length)[0] ?? null,
      seasons: optionsFromNotion("seasons", optionNames(property(page, ["Time to Travel", "Saison"])), unknown),
      durations: optionsFromNotion("durations", optionNames(property(page, ["Duration", "Durée"])), unknown),
      nights: nights !== null && Number.isInteger(nights) && nights <= 365 ? nights : null,
      favorite: checked(page, ["Favorite", "Favori"]),
      booked: checked(page, ["Booked", "Réservé"]),
      plannedTime: textOf(property(page, ["(Planned) Time", "Planned Time", "Quand"])).slice(0, 100) || null,
    },
  };
}

export async function buildBucketPlan(client: NotionClient, databaseIds: readonly string[]): Promise<BucketPlan> {
  const plan: BucketPlan = { destinations: [], unknown: [] };
  for (const id of databaseIds) {
    for (const source of await client.dataSources(id)) {
      for (const page of await client.queryDataSource(source.id)) {
        if (page.in_trash) continue;
        const destination = readDestinationPage(page, plan.unknown);
        if (destination) plan.destinations.push(destination);
      }
    }
  }
  plan.unknown = [...new Set(plan.unknown)].sort();
  return plan;
}

export type BucketCounts = { destinations: number; existing: number };

/** Écrit le plan, tout ou rien ; ne modifie jamais une ligne déjà importée. */
export async function applyBucketPlan(pool: Pool, plan: BucketPlan, actor: Actor = "owner", today = localDate()): Promise<BucketCounts> {
  return withTransaction(pool, async (client) => {
    const known = new Set(
      (
        await client.query<{ external_id: string }>(`SELECT external_id FROM items WHERE source = $1 AND external_id IS NOT NULL`, [
          NOTION_SOURCE,
        ])
      ).rows.map((r) => pageKey(r.external_id)),
    );
    const counts: BucketCounts = { destinations: 0, existing: 0 };
    const contextId = await personalContextId(client);
    for (const d of plan.destinations) {
      if (known.has(pageKey(d.externalId))) {
        counts.existing++;
        continue;
      }
      const done = d.details.status === "done";
      const item = await createItem(
        client,
        {
          kind: "goal",
          title: d.title,
          contextId,
          source: NOTION_SOURCE,
          externalId: d.externalId,
          // Vécue dans Notion, sans date : cochée « avant SYLAS », pas aujourd'hui.
          metadata: { list: "lore", done, doneOn: null, module: "hall-of-fame", importedOn: today },
        },
        actor,
      );
      const x = d.details;
      await client.query(
        `INSERT INTO bucket_details (item_id, status, continents, trip_types, budget, seasons, durations, nights, favorite, booked, planned_time)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [item.id, x.status, x.continents, x.tripTypes, x.budget, x.seasons, x.durations, x.nights, x.favorite, x.booked, x.plannedTime],
      );
      counts.destinations++;
    }
    await emitEvent(client, { type: "import.notion_bucket_completed", actor, payload: counts });
    await audit(client, { actor, action: "imports.notion_applied", details: { kind: "bucket", ...counts, unknown: plan.unknown.length } });
    return counts;
  });
}
