import { withTransaction, type Pool, type PoolClient } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { createBook } from "../../domains/inventory/books";
import {
  bookFormatFromNotion,
  bookStatusFromNotion,
  ratingFromNotion,
  wishPriorityFromNotion,
  type BookFormat,
  type BookStatus,
  type WishPriority,
} from "../../domains/inventory/format";
import { createWish, updateWish } from "../../domains/inventory/wishes";
import type { NotionClient, NotionPage } from "./client";
import { NOTION_SOURCE } from "./importer";
import { numberOf, optionNames, pageKey, property, relationIds, textOf, titleOf } from "./knowledge";

/**
 * Import Notion de la bibliothèque et de la wishlist (lot 8, ADR 0034). Même
 * méthode que les lots précédents (ADR 0016) : lecture seule, plan relisible
 * (essai), écriture en une transaction, rejouable sans doublon.
 *
 * Bibliothèque : les deux modèles de Notion d'Alex sont lus (« Library », avec
 * auteurs et genres en relations, et « My Library », avec des listes) ; seule
 * la source de données des livres est prise (pas celles des auteurs, genres ou
 * notes de la même base). Wishlist : nom, description, prix, priorité, lien,
 * catégorie. Les images de Notion ne sont pas reprises (leurs adresses
 * expirent) ; une valeur inconnue est signalée, jamais inventée.
 */
export type InventorySources = { library: string[]; wishlist: string[] };

export type PlannedBook = {
  externalId: string;
  title: string;
  authors: string[];
  status: BookStatus;
  format: BookFormat;
  rating: number | null;
  pages: number | null;
  publishedYear: number | null;
  startedOn: string | null;
  finishedOn: string | null;
  notes: string | null;
};

export type PlannedWish = {
  externalId: string;
  name: string;
  notes: string | null;
  price: number | null;
  priority: WishPriority;
  category: string | null;
  /** Toutes les catégories reliées dans Notion, dans leur ordre (30/12/2026). */
  categories: string[];
  url: string | null;
};

export type InventoryPlan = { books: PlannedBook[]; wishes: PlannedWish[]; unknown: string[] };

type Titles = (ids: string[]) => Promise<string[]>;

function dateRange(page: NotionPage, names: string[]): { start: string | null; end: string | null } {
  const value = property(page, names, ["date"])?.date as { start?: string; end?: string | null } | null | undefined;
  const day = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
  return { start: day(value?.start), end: day(value?.end) };
}

/** Une page d'une bibliothèque Notion → un livre. `titles` lit les noms des pages reliées (auteurs, genres). */
export async function readBookPage(page: NotionPage, titles: Titles, unknown: string[], today = localDate()): Promise<PlannedBook | null> {
  const title = titleOf(page).slice(0, 300);
  if (!title) return null;
  const authorProp = property(page, ["Author", "Authors", "Auteur", "Auteurs"]);
  const authors = (
    authorProp?.type === "relation"
      ? await titles(relationIds(authorProp))
      : optionNames(authorProp).length
        ? optionNames(authorProp)
        : [textOf(authorProp)]
  )
    .map((a) => a.trim())
    .filter(Boolean)
    .slice(0, 20);
  const statusText = optionNames(property(page, ["Status", "Statut"]))[0] ?? null;
  const status = bookStatusFromNotion(statusText);
  if (statusText && !status) unknown.push(`État de lecture : ${statusText}`);
  const formatText = optionNames(property(page, ["Format"]))[0] ?? null;
  const format = bookFormatFromNotion(formatText);
  if (formatText && !format) unknown.push(`Format : ${formatText}`);
  const genreProp = property(page, ["Genres", "Genre"]);
  const genres = genreProp?.type === "relation" ? await titles(relationIds(genreProp)) : optionNames(genreProp);
  const read = dateRange(page, ["Date Read", "Dates", "Date de lecture"]);
  const yearFinished = numberOf(property(page, ["Year Finished", "Année"]));
  let finishedOn = read.end ?? read.start ?? (yearFinished && Number.isInteger(yearFinished) ? `${yearFinished}-12-31` : null);
  if (finishedOn && finishedOn > today) finishedOn = today;
  const startedOn = read.end && read.start && read.start <= read.end ? read.start : null;
  const pages = numberOf(property(page, ["Total Pages", "Pages"]));
  const release = numberOf(property(page, ["Release Year", "Année de parution"]));
  return {
    externalId: page.id,
    title,
    authors,
    status: status ?? (finishedOn ? "read" : "to_read"),
    format: format ?? "paper",
    rating: ratingFromNotion(optionNames(property(page, ["My Rating", "Rating", "Note"]))[0] ?? null),
    pages: pages && Number.isInteger(pages) && pages <= 100000 ? pages : null,
    publishedYear: release && Number.isInteger(release) && release >= 1000 && release <= 2100 ? release : null,
    startedOn,
    finishedOn: (status ?? "read") === "read" ? finishedOn : null,
    notes: genres.length ? `Genres : ${genres.slice(0, 10).join(", ")}`.slice(0, 5000) : null,
  };
}

/** Lien d'une propriété « fichiers » (lien externe seulement : les fichiers de Notion expirent). */
function externalLink(page: NotionPage, names: string[]): string | null {
  const prop = property(page, names);
  if (!prop) return null;
  if (prop.type === "url") return textOf(prop) || null;
  if (prop.type !== "files") return null;
  for (const file of (prop.files as { type?: string; external?: { url?: string }; name?: string }[] | null) ?? []) {
    const url = file.external?.url ?? (file.name && /^https?:\/\//.test(file.name) ? file.name : undefined);
    if (url && /^https?:\/\/\S+$/i.test(url) && url.length <= 1000) return url;
  }
  return null;
}

export async function readWishPage(page: NotionPage, titles: Titles, unknown: string[]): Promise<PlannedWish | null> {
  const name = titleOf(page).slice(0, 200);
  if (!name) return null;
  const priorityText = optionNames(property(page, ["Priority", "Priorité"]))[0] ?? null;
  const priority = wishPriorityFromNotion(priorityText);
  if (priorityText && !priority) unknown.push(`Priorité : ${priorityText}`);
  const categoryProp = property(page, ["Category", "Catégorie"]);
  const categories = (categoryProp?.type === "relation" ? await titles(relationIds(categoryProp).slice(0, 8)) : optionNames(categoryProp))
    .map((c) => c.trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 8);
  const category = categories[0];
  return {
    externalId: page.id,
    name,
    notes: textOf(property(page, ["Description", "Notes"])).slice(0, 5000) || null,
    price: numberOf(property(page, ["Price", "Prix"])),
    priority: priority ?? "medium",
    category: category || null,
    categories,
    url: externalLink(page, ["Link", "Lien", "URL"]),
  };
}

/** Pages des sources de données qui ressemblent à `wanted` (une bibliothèque a aussi ses auteurs et genres). */
async function pagesFrom(client: NotionClient, databaseId: string, wanted: (properties: string[]) => boolean): Promise<NotionPage[]> {
  const pages: NotionPage[] = [];
  for (const source of await client.dataSources(databaseId)) {
    const schema = await client.dataSource(source.id);
    if (!wanted(Object.keys(schema.properties).map((p) => p.toLowerCase().trim()))) continue;
    for (const page of await client.queryDataSource(source.id)) if (!page.in_trash) pages.push(page);
  }
  return pages;
}

function titleReader(client: NotionClient): Titles {
  const cache = new Map<string, string>();
  return async (ids) => {
    const out: string[] = [];
    for (const id of ids.slice(0, 20)) {
      if (!cache.has(id)) {
        try {
          cache.set(id, titleOf(await client.page(id)));
        } catch {
          cache.set(id, "");
        }
      }
      const name = cache.get(id);
      if (name) out.push(name);
    }
    return out;
  };
}

export async function buildInventoryPlan(
  client: NotionClient,
  sources: Partial<InventorySources>,
  today = localDate(),
): Promise<InventoryPlan> {
  const plan: InventoryPlan = { books: [], wishes: [], unknown: [] };
  const titles = titleReader(client);
  const isLibrary = (props: string[]) =>
    props.includes("status") && (props.includes("author") || props.includes("total pages") || props.includes("format"));
  for (const id of sources.library ?? []) {
    for (const page of await pagesFrom(client, id, isLibrary)) {
      const book = await readBookPage(page, titles, plan.unknown, today);
      if (book) plan.books.push(book);
    }
  }
  for (const id of sources.wishlist ?? []) {
    for (const page of await pagesFrom(client, id, () => true)) {
      const wish = await readWishPage(page, titles, plan.unknown);
      if (wish) plan.wishes.push(wish);
    }
  }
  plan.unknown = [...new Set(plan.unknown)].sort();
  return plan;
}

/** `refreshed` : envies déjà importées dont la priorité ou les catégories ont été remises au format de Notion. */
export type InventoryCounts = { books: number; wishes: number; existing: number; refreshed: number };

/** Le même nom, aux majuscules et aux espaces près. */
const nameKey = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();

// Avant le 30/12/2026, l'import ramenait cinq priorités à trois : c'est ce qu'une envie jamais retouchée porte encore.
const LEGACY_PRIORITY: Partial<Record<WishPriority, WishPriority>> = { work: "high", goal: "medium" };

/**
 * Écrit le plan, tout ou rien ; ne modifie jamais ce qui a déjà été importé. Une exception (30/12/2026) : une envie
 * importée avant les cinq priorités et les catégories multiples, et jamais retouchée dans SYLAS, reçoit sa vraie
 * priorité et toutes ses catégories. Une envie obtenue, ou changée par Alex, reste telle quelle.
 */
export async function applyInventoryPlan(pool: Pool, plan: InventoryPlan, actor: Actor = "owner"): Promise<InventoryCounts> {
  return withTransaction(pool, async (client) => {
    const known = await importedKeys(client);
    const counts: InventoryCounts = { books: 0, wishes: 0, existing: 0, refreshed: 0 };
    for (const book of plan.books) {
      if (known.has(pageKey(book.externalId))) {
        counts.existing++;
        continue;
      }
      const { externalId, ...input } = book;
      await createBook(client, input, actor, { externalId, source: "notion" });
      counts.books++;
    }
    // 01/01/2027 : une envie ajoutée à la main ou par un agent (sans identifiant Notion) qui porte le même nom est la
    // même envie ; la recréer ferait un doublon dans la wishlist.
    const byHand = new Set(
      (
        await client.query<{ title: string }>(
          `SELECT i.title FROM wishes w JOIN items i ON i.id = w.item_id WHERE i.external_id IS NULL AND i.archived_at IS NULL`,
        )
      ).rows.map((r) => nameKey(r.title)),
    );
    for (const wish of plan.wishes) {
      if (known.has(pageKey(wish.externalId))) {
        counts.existing++;
        if (await refreshWish(client, wish, actor)) counts.refreshed++;
        continue;
      }
      if (byHand.has(nameKey(wish.name))) {
        counts.existing++;
        continue;
      }
      const { externalId, ...input } = wish;
      await createWish(client, input, actor, externalId);
      counts.wishes++;
    }
    await emitEvent(client, { type: "import.notion_inventory_completed", actor, payload: counts });
    await audit(client, {
      actor,
      action: "imports.notion_applied",
      details: { kind: "inventory", ...counts, unknown: plan.unknown.length },
    });
    return counts;
  });
}

async function refreshWish(client: PoolClient, wish: PlannedWish, actor: Actor): Promise<boolean> {
  const rows = (
    await client.query<{ item_id: string; external_id: string; priority: WishPriority; categories: string[] }>(
      `SELECT w.item_id, i.external_id, w.priority, w.categories FROM wishes w JOIN items i ON i.id = w.item_id
        WHERE i.source = $1 AND i.external_id IS NOT NULL AND i.archived_at IS NULL AND w.obtained_on IS NULL`,
      [NOTION_SOURCE],
    )
  ).rows;
  const current = rows.find((r) => pageKey(r.external_id) === pageKey(wish.externalId));
  if (!current) return false;
  const untouched =
    current.priority === (LEGACY_PRIORITY[wish.priority] ?? wish.priority) && current.categories.every((c) => wish.categories.includes(c));
  const same = current.priority === wish.priority && current.categories.length === wish.categories.length;
  if (!untouched || same) return false;
  await updateWish(client, current.item_id, { priority: wish.priority, categories: wish.categories }, actor);
  return true;
}

async function importedKeys(client: PoolClient): Promise<Set<string>> {
  const rows = (
    await client.query<{ external_id: string }>(`SELECT external_id FROM items WHERE source = $1 AND external_id IS NOT NULL`, [
      NOTION_SOURCE,
    ])
  ).rows;
  return new Set(rows.map((r) => pageKey(r.external_id)));
}
