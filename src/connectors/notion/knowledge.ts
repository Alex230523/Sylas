import type { z } from "zod";
import { withTransaction, type Pool, type PoolClient } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import type { DocNode, NoteDoc } from "../../domains/notes/doc";
import { createNote, updateNote } from "../../domains/notes/notes";
import { createQuote } from "../../domains/notes/quotes";
import {
  CYCLES,
  DIFFICULTIES,
  ELEMENT_STATUSES,
  EXPOSURES,
  HARDINESS,
  NOTION_SYNONYMS,
  PLANT_STATUSES,
  PRIORITIES,
  SOILS,
  SPACE_STATUSES,
  TOXICITY,
  USES,
  ZONES,
  codeFor,
  monthNumbers,
} from "../../domains/homestead/format";
import { createPlant, type plantInputSchema } from "../../domains/homestead/plants";
import { createElement, createSpace, type elementInputSchema, type spaceInputSchema } from "../../domains/homestead/spaces";
import { plainText, type NotionClient, type NotionPage } from "./client";
import { loadBlockTree, NOTION_SOURCE } from "./importer";
import type { BlockNode } from "./plan";

/**
 * Import des notes et du Homestead depuis Notion (lot 7, ADR 0032 et 0033).
 * Même méthode que les lots 1 et 5 (ADR 0016) : LECTURE de Notion, plan
 * qu'on peut relire (essai), puis écriture en une seule transaction.
 *
 * - « Notes » et « Resources » : une note par page, son contenu (titres,
 *   listes, cases, citations, code) devenu document à blocs ; l'étiquette
 *   ou le type devient la catégorie, le statut « Pinned » épingle ;
 * - « Citations » : une citation par page (auteur, thème, langue) ;
 * - « Rooms », « Catégories élément », « Plantes et arbre » : espaces,
 *   éléments et plantes, avec leurs relations (élément → espaces, plante →
 *   espace).
 *
 * Rejouable : chaque élément garde l'identifiant de sa page Notion
 * (items.source = 'notion') ; ce qui existe déjà n'est ni recréé ni modifié.
 * Une valeur de liste que SYLAS ne connaît pas est signalée, jamais inventée.
 */
export type KnowledgeSources = {
  notes: string[];
  resources: string[];
  quotes: string[];
  rooms: string[];
  elements: string[];
  plants: string[];
};

export type PlannedNote = {
  externalId: string;
  title: string;
  category: string | null;
  pinned: boolean;
  body: NoteDoc;
  occurredAt: Date | null;
};
export type PlannedQuote = { externalId: string; text: string; author: string | null; theme: string | null; language: string | null };
export type PlannedSpace = {
  externalId: string;
  name: string;
  zones: string[];
  status: string;
  priority: string;
  phase: number;
  budget: number | null;
};
export type PlannedElement = { externalId: string; name: string; status: string; cost: number | null; spaces: string[] };
export type PlannedPlant = {
  externalId: string;
  name: string;
  cycle: string | null;
  difficulty: string | null;
  status: string;
  sowMonths: number[];
  plantMonths: number[];
  harvestMonths: number[];
  exposure: string[];
  soil: string[];
  hardyTo: string[];
  toxicTo: string[];
  uses: string[];
  temperature: string | null;
  space: string | null;
};

export type KnowledgePlan = {
  notes: PlannedNote[];
  quotes: PlannedQuote[];
  spaces: PlannedSpace[];
  elements: PlannedElement[];
  plants: PlannedPlant[];
  /** Valeurs de liste inconnues de SYLAS (« Zone : Serre »), à relire dans l'essai. */
  unknown: string[];
  /** Blocs de Notion sans équivalent (images, fichiers, sous-pages…) : ils restent dans Notion. */
  ignoredBlocks: number;
};

type Property = NotionPage["properties"][string];

/** Identifiant de page comparable entre une page et une relation (avec ou sans tirets). */
export function pageKey(id: string): string {
  return id.replaceAll("-", "").toLowerCase();
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Propriété d'une page par son nom (casse, accents et ponctuation ignorés), de l'un des types voulus. */
export function property(page: NotionPage, names: string[], types?: string[]): Property | null {
  const wanted = new Set(names.map(fold));
  for (const [name, prop] of Object.entries(page.properties)) {
    if (wanted.has(fold(name)) && (!types || types.includes(prop.type))) return prop;
  }
  return null;
}

export function titleOf(page: NotionPage): string {
  const prop = Object.values(page.properties).find((p) => p.type === "title");
  return prop ? plainText(prop.title) : "";
}

/** Valeurs d'une liste (select, multi-select ou statut). */
export function optionNames(prop: Property | null): string[] {
  if (!prop) return [];
  if (prop.type === "multi_select")
    return ((prop.multi_select as { name?: string }[] | null) ?? []).map((o) => (o.name ?? "").trim()).filter(Boolean);
  if (prop.type === "select" || prop.type === "status") {
    const name = ((prop[prop.type] as { name?: string } | null) ?? null)?.name?.trim();
    return name ? [name] : [];
  }
  return [];
}

export function textOf(prop: Property | null): string {
  if (!prop) return "";
  if (prop.type === "rich_text") return plainText(prop.rich_text);
  if (prop.type === "title") return plainText(prop.title);
  if (prop.type === "url") return typeof prop.url === "string" ? prop.url.trim() : "";
  return optionNames(prop).join(", ");
}

export function numberOf(prop: Property | null): number | null {
  if (!prop || prop.type !== "number") return null;
  return typeof prop.number === "number" && Number.isFinite(prop.number) && prop.number >= 0 ? prop.number : null;
}

export function relationIds(prop: Property | null): string[] {
  if (!prop || prop.type !== "relation") return [];
  return ((prop.relation as { id?: string }[] | null) ?? []).map((r) => (r.id ? pageKey(r.id) : "")).filter(Boolean);
}

function dateOf(page: NotionPage, names: string[]): Date | null {
  const start = (property(page, names, ["date"])?.date as { start?: string } | null | undefined)?.start;
  const date = start ? new Date(start) : page.created_time ? new Date(page.created_time) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

// ── Contenu d'une page → document à blocs (fonction pure) ────────────────

const LISTS: Record<string, "bulletList" | "orderedList" | "taskList"> = {
  bulleted_list_item: "bulletList",
  numbered_list_item: "orderedList",
  to_do: "taskList",
};

const text = (value: string): DocNode[] => (value ? [{ type: "text", text: value }] : []);
const paragraph = (value: string): DocNode => (value ? { type: "paragraph", content: text(value) } : { type: "paragraph" });

/**
 * Blocs de Notion (texte brut, sans mise en forme) → document de note. Les
 * listes consécutives se regroupent ; un bloc « toggle » devient un
 * paragraphe suivi de son contenu. Rend aussi le nombre de blocs sans
 * équivalent (images, fichiers, sous-pages, bases).
 */
export function blocksToDoc(blocks: BlockNode[]): { doc: NoteDoc; ignored: number } {
  let ignored = 0;
  const convert = (list: BlockNode[]): DocNode[] => {
    const out: DocNode[] = [];
    for (let i = 0; i < list.length; i++) {
      const block = list[i]!;
      const listType = LISTS[block.type];
      if (listType) {
        const items: DocNode[] = [];
        while (i < list.length && list[i]!.type === block.type) {
          const item = list[i]!;
          const inner = [paragraph(item.text), ...convert(item.children)];
          items.push(
            listType === "taskList"
              ? { type: "taskItem", attrs: { checked: item.checked }, content: inner }
              : { type: "listItem", content: inner },
          );
          i++;
        }
        i--;
        out.push({ type: listType, content: items });
        continue;
      }
      switch (block.type) {
        case "paragraph":
          if (block.text) out.push(paragraph(block.text));
          break;
        case "heading_1":
        case "heading_2":
        case "heading_3":
          if (block.text) out.push({ type: "heading", attrs: { level: Number(block.type.slice(-1)) }, content: text(block.text) });
          break;
        case "quote":
        case "callout":
          if (block.text) out.push({ type: "blockquote", content: [paragraph(block.text)] });
          break;
        case "code":
          if (block.text) out.push({ type: "codeBlock", attrs: { language: null }, content: text(block.text) });
          break;
        case "divider":
          out.push({ type: "horizontalRule" });
          break;
        case "toggle":
          if (block.text) out.push(paragraph(block.text));
          break;
        default:
          if (block.text) out.push(paragraph(block.text));
          else ignored++;
      }
      // Le contenu d'un bloc qui n'est pas une liste suit le bloc (Notion l'indente seulement).
      if (block.children.length) out.push(...convert(block.children));
    }
    return out;
  };
  const content = convert(blocks);
  return { doc: { type: "doc", content: content.length ? content : [{ type: "paragraph" }] }, ignored };
}

// ── Lecture des pages (fonctions pures, testées sans Notion) ─────────────

const ZONE_LABELS = Object.fromEntries(Object.entries(ZONES).map(([code, z]) => [code, z.label]));

/** Codes connus d'une liste de valeurs ; les inconnues partent dans `unknown`. */
function codes(values: string[], map: Record<string, string>, synonyms: Record<string, string>, what: string, unknown: string[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    const code = codeFor(map, value, synonyms);
    if (code) out.push(code);
    else unknown.push(`${what} : ${value}`);
  }
  return [...new Set(out)];
}

function oneCode(
  values: string[],
  map: Record<string, string>,
  synonyms: Record<string, string>,
  what: string,
  unknown: string[],
): string | null {
  return codes(values.slice(0, 1), map, synonyms, what, unknown)[0] ?? null;
}

/** Une page des bases « Notes » ou « Resources ». */
export function readNotePage(page: NotionPage, blocks: BlockNode[], kind: "note" | "resource"): { note: PlannedNote; ignored: number } {
  const { doc, ignored } = blocksToDoc(blocks);
  const status = optionNames(property(page, ["Status", "Statut"])).map(fold);
  const category =
    kind === "resource"
      ? (optionNames(property(page, ["Type"]))[0] ?? "Ressource")
      : (optionNames(property(page, ["Tags", "Étiquettes", "Tag"]))[0] ?? null);
  const url = textOf(property(page, ["URL", "Lien", "Link"], ["url"]));
  if (url && /^https?:\/\/\S+$/i.test(url) && url.length <= 2000) {
    doc.content!.unshift({ type: "paragraph", content: [{ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }] });
  }
  return {
    note: {
      externalId: page.id,
      title: (titleOf(page) || "Sans titre").slice(0, 300),
      category: category ? category.slice(0, 60) : null,
      pinned: status.includes("pinned"),
      body: doc,
      occurredAt: dateOf(page, ["Date", "Created", "Créé le"]),
    },
    ignored,
  };
}

export function readQuotePage(page: NotionPage): PlannedQuote | null {
  const quoteText = titleOf(page).replace(/^[«"“\s]+|[»"”\s]+$/g, "");
  if (!quoteText) return null;
  const language = optionNames(property(page, ["Langue", "Language"]))[0]?.toLowerCase() ?? "";
  return {
    externalId: page.id,
    text: quoteText.slice(0, 2000),
    author: textOf(property(page, ["Auteur", "Author"])).slice(0, 200) || null,
    theme: (optionNames(property(page, ["Thème", "Theme"]))[0] ?? textOf(property(page, ["Thème", "Theme"]))).slice(0, 60) || null,
    language: /^[a-z]{2}$/.test(language) ? language : null,
  };
}

/** « Début » = phase 1 ; « Phase 3 » = 3 ; sinon 1. */
export function phaseOf(values: string[]): number {
  const digit = /([1-9])/.exec(values[0] ?? "");
  return digit ? Number(digit[1]) : 1;
}

export function readRoomPage(page: NotionPage, unknown: string[]): PlannedSpace {
  return {
    externalId: page.id,
    name: (titleOf(page) || "Espace").slice(0, 200),
    zones: codes(optionNames(property(page, ["Zones - Besoin", "Zones", "Zone"])), ZONE_LABELS, NOTION_SYNONYMS.zones, "Zone", unknown),
    status:
      oneCode(optionNames(property(page, ["Statut", "Status"])), SPACE_STATUSES, NOTION_SYNONYMS.status, "Statut d'espace", unknown) ??
      "idea",
    priority:
      oneCode(optionNames(property(page, ["Priorité", "Priority"])), PRIORITIES, NOTION_SYNONYMS.priority, "Priorité", unknown) ?? "medium",
    phase: phaseOf(optionNames(property(page, ["Phases", "Phase"]))),
    budget: numberOf(property(page, ["Budget estimé", "Budget"])),
  };
}

export function readElementPage(page: NotionPage, unknown: string[]): PlannedElement {
  return {
    externalId: page.id,
    name: (titleOf(page) || "Élément").slice(0, 200),
    status: oneCode(optionNames(property(page, ["Statut", "Status"])), ELEMENT_STATUSES, {}, "Statut d'élément", unknown) ?? "idea",
    cost: numberOf(property(page, ["Coût estimé", "Cout estime", "Coût"])),
    spaces: relationIds(property(page, ["Rooms", "Espaces", "Espace"], ["relation"])),
  };
}

export function readPlantPage(page: NotionPage, unknown: string[]): PlannedPlant {
  const list = (names: string[]) => optionNames(property(page, names));
  return {
    externalId: page.id,
    name: (titleOf(page) || "Plante").slice(0, 200),
    cycle: oneCode(list(["Cycle"]), CYCLES, {}, "Cycle", unknown),
    difficulty: oneCode(list(["Difficulté", "Difficulte"]), DIFFICULTIES, {}, "Difficulté", unknown),
    status: oneCode(list(["Statut", "Status"]), PLANT_STATUSES, {}, "Statut de plante", unknown) ?? "idea",
    sowMonths: monthNumbers(list(["Semis"])),
    plantMonths: monthNumbers(list(["Plantation"])),
    harvestMonths: monthNumbers(list(["Récolte", "Recolte"])),
    exposure: codes(list(["Exposition"]), EXPOSURES, {}, "Exposition", unknown),
    soil: codes(list(["Sol"]), SOILS, {}, "Sol", unknown),
    hardyTo: codes(list(["Résistant à", "Resistant a"]), HARDINESS, {}, "Résistance", unknown),
    toxicTo: codes(list(["Toxique"]), TOXICITY, NOTION_SYNONYMS.toxicity, "Toxique pour", unknown),
    uses: codes(list(["Usage", "Usages"]), USES, NOTION_SYNONYMS.uses, "Usage", unknown),
    temperature: textOf(property(page, ["Température", "Temperature"])).slice(0, 120) || null,
    space: relationIds(property(page, ["Espace", "Rooms", "Espaces"], ["relation"]))[0] ?? null,
  };
}

// ── Lecture de Notion ────────────────────────────────────────────────────

export async function pagesOf(client: NotionClient, databaseId: string): Promise<NotionPage[]> {
  const pages: NotionPage[] = [];
  for (const source of await client.dataSources(databaseId)) {
    for (const page of await client.queryDataSource(source.id)) if (!page.in_trash) pages.push(page);
  }
  return pages;
}

/** Lit Notion (lecture seule) et prépare le plan d'import. */
export async function buildKnowledgePlan(client: NotionClient, sources: Partial<KnowledgeSources>): Promise<KnowledgePlan> {
  const plan: KnowledgePlan = { notes: [], quotes: [], spaces: [], elements: [], plants: [], unknown: [], ignoredBlocks: 0 };
  for (const [kind, ids] of [
    ["note", sources.notes ?? []],
    ["resource", sources.resources ?? []],
  ] as const) {
    for (const id of ids) {
      for (const page of await pagesOf(client, id)) {
        const { note, ignored } = readNotePage(page, await loadBlockTree(client, page.id), kind);
        plan.notes.push(note);
        plan.ignoredBlocks += ignored;
      }
    }
  }
  for (const id of sources.quotes ?? []) {
    for (const page of await pagesOf(client, id)) {
      const quote = readQuotePage(page);
      if (quote) plan.quotes.push(quote);
    }
  }
  for (const id of sources.rooms ?? []) for (const page of await pagesOf(client, id)) plan.spaces.push(readRoomPage(page, plan.unknown));
  for (const id of sources.elements ?? [])
    for (const page of await pagesOf(client, id)) plan.elements.push(readElementPage(page, plan.unknown));
  for (const id of sources.plants ?? []) for (const page of await pagesOf(client, id)) plan.plants.push(readPlantPage(page, plan.unknown));
  plan.unknown = [...new Set(plan.unknown)].sort();
  return plan;
}

// ── Écriture dans SYLAS ──────────────────────────────────────────────────

export type KnowledgeCounts = { notes: number; quotes: number; spaces: number; elements: number; plants: number; existing: number };

/** Écrit le plan, tout ou rien ; ne modifie jamais ce qui a déjà été importé. */
export async function applyKnowledgePlan(pool: Pool, plan: KnowledgePlan, actor: Actor = "owner"): Promise<KnowledgeCounts> {
  return withTransaction(pool, async (client) => {
    const known = await importedIds(client);
    const counts: KnowledgeCounts = { notes: 0, quotes: 0, spaces: 0, elements: 0, plants: 0, existing: 0 };
    /** Clé de page Notion → identifiant SYLAS de l'espace (déjà là ou créé maintenant). */
    const spaces = new Map<string, string>();
    for (const [key, id] of known) spaces.set(key, id);
    const already = (externalId: string) => {
      if (!known.has(pageKey(externalId))) return false;
      counts.existing++;
      return true;
    };

    for (const space of plan.spaces) {
      if (already(space.externalId)) continue;
      // Les codes viennent des listes de SYLAS (codeFor) ; le schéma du cœur les revérifie.
      const { externalId, ...input } = space;
      const id = await createSpace(client, input as z.input<typeof spaceInputSchema>, actor, externalId);
      spaces.set(pageKey(space.externalId), id);
      counts.spaces++;
    }
    const spaceIds = async (keys: string[]) => {
      const ids = keys.map((k) => spaces.get(k)).filter((id): id is string => Boolean(id));
      if (!ids.length) return [];
      // Une relation peut viser une page qui n'est pas un espace : on ne garde que les espaces.
      return (
        await client.query<{ item_id: string }>(`SELECT item_id FROM homestead_spaces WHERE item_id = ANY($1::uuid[])`, [ids])
      ).rows.map((r) => r.item_id);
    };
    for (const element of plan.elements) {
      if (already(element.externalId)) continue;
      const input = { name: element.name, status: element.status, cost: element.cost, spaceIds: await spaceIds(element.spaces) };
      await createElement(client, input as z.input<typeof elementInputSchema>, actor, element.externalId);
      counts.elements++;
    }
    for (const plant of plan.plants) {
      if (already(plant.externalId)) continue;
      const { externalId, space, name, ...rest } = plant;
      const input = { ...rest, name, spaceId: (await spaceIds(space ? [space] : []))[0] ?? null };
      await createPlant(client, input as z.input<typeof plantInputSchema>, actor, externalId);
      counts.plants++;
    }
    for (const note of plan.notes) {
      if (already(note.externalId)) continue;
      const id = await createNote(client, { title: note.title, body: note.body, category: note.category }, actor, {
        externalId: note.externalId,
        occurredAt: note.occurredAt ?? undefined,
      });
      if (note.pinned) await updateNote(client, id, { pinned: true }, actor);
      counts.notes++;
    }
    for (const quote of plan.quotes) {
      if (already(quote.externalId)) continue;
      await createQuote(
        client,
        { text: quote.text, author: quote.author, theme: quote.theme, language: quote.language },
        actor,
        quote.externalId,
      );
      counts.quotes++;
    }

    await emitEvent(client, { type: "import.notion_knowledge_completed", actor, payload: counts });
    await audit(client, {
      actor,
      action: "imports.notion_applied",
      details: { kind: "knowledge", ...counts, unknown: plan.unknown.length, ignoredBlocks: plan.ignoredBlocks },
    });
    return counts;
  });
}

/** Pages Notion déjà importées (clé sans tirets → identifiant SYLAS). */
async function importedIds(client: PoolClient): Promise<Map<string, string>> {
  const rows = (
    await client.query<{ external_id: string; id: string }>(
      `SELECT external_id, id FROM items WHERE source = $1 AND external_id IS NOT NULL`,
      [NOTION_SOURCE],
    )
  ).rows;
  return new Map(rows.map((r) => [pageKey(r.external_id), r.id]));
}
