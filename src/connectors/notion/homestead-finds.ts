import { withTransaction, type Pool } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import type { DocNode, NoteDoc } from "../../domains/notes/doc";
import { createNote, updateNote } from "../../domains/notes/notes";
import { createFind } from "../../domains/homestead/finds";
import {
  cleanUrl,
  fold,
  prosOrCons,
  siteOf,
  themeOfHeading,
  type FindKind,
  type FindStatus,
  type FindTheme,
} from "../../domains/homestead/finds-format";
import { createListing } from "../../domains/homestead/land";
import { codeFor, RESILIENCE, SETTLEMENTS, type ListingStatus, type Resilience, type Settlement } from "../../domains/homestead/format";
import type { NotionClient, NotionPage } from "./client";
import { loadBlockTree, NOTION_SOURCE } from "./importer";
import { numberOf, optionNames, pageKey, pagesOf, property, relationIds, textOf, titleOf } from "./knowledge";
import type { BlockNode } from "./plan";

/**
 * Import du reste du Homestead de Notion (lot 11, ADR 0038), même méthode que
 * les lots précédents (ADR 0016) : LECTURE de Notion, essai qu'on relit, puis
 * écriture en une transaction ; rejouable (chaque fiche garde son
 * identifiant Notion) ; une valeur inconnue est signalée, jamais inventée.
 *
 * - la page « Projet Homestead » (`--catalogue`) : le catalogue par thème
 *   (produits et fournisseurs avec leurs ✅ / ❌), la boîte à idées et
 *   « Design & Inspiration » (idées), les outils et ressources (liens
 *   utiles), le guide esthétique et les idées de vente (deux notes) ;
 * - la base « Éléments - Homestead » (`--equipements`) : les équipements
 *   repérés, rattachés à leur catégorie (les éléments du lot 7) ;
 * - la base « Recherche d'endroit » (`--lieux`) : les lieux, dans Terrains.
 * Les fichiers et photos de Notion ne sont pas repris (comptés).
 */
export type FindsSources = { catalogue: string[]; equipments: string[]; places: string[] };

export type PlannedFind = {
  externalId: string;
  title: string;
  kind: FindKind;
  status: Exclude<FindStatus, "inbox">;
  theme: FindTheme | null;
  shelf: string | null;
  url: string | null;
  notes: string | null;
  pros: string | null;
  cons: string | null;
  /** Clé de la page Notion de sa catégorie (élément du lot 7). */
  element: string | null;
};

export type PlannedPlace = {
  externalId: string;
  title: string;
  country: string | null;
  status: ListingStatus;
  price: number | null;
  surfaceM2: number | null;
  resilientTo: Resilience[];
  distance: string | null;
  settlement: Settlement | null;
  url: string | null;
};

export type PlannedFindNote = { externalId: string; title: string; category: string; pinned: boolean; body: NoteDoc };

export type FindsPlan = {
  finds: PlannedFind[];
  places: PlannedPlace[];
  notes: PlannedFindNote[];
  unknown: string[];
  ignored: number;
  duplicates: number;
};

// ── Catalogue de la page (fonctions pures, testées sans Notion) ──────────

type Mode =
  | { kind: "skip" }
  | { kind: "box" }
  | { kind: "guide" }
  | { kind: "ideas" }
  | { kind: "business" }
  | { kind: "resources"; theme: FindTheme }
  | { kind: "products"; theme: FindTheme; shelf: string | null };

const HEADINGS = new Set(["heading_1", "heading_2", "heading_3"]);
const CONTAINERS = new Set(["callout", "toggle", "column_list", "column", "synced_block", "quote"]);

/** Titre de section sans emoji ni ponctuation de tête (« 🐟 Aquariums » → « Aquariums »). */
function cleanHeading(text: string): string {
  return text.replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

/** Ce que devient une section du catalogue, d'après son titre. */
export function sectionOf(heading: string, level: number, current: Mode, unknown: string[]): Mode {
  const f = fold(heading);
  if (f.startsWith("boite a idees")) return { kind: "box" };
  if (f.startsWith("recherche d") || f.startsWith("rooms")) return { kind: "skip" };
  if (f.includes("guide esthetique")) return { kind: "guide" };
  if (f.includes("inspiration")) return { kind: "ideas" };
  if (f.includes("outils de design")) return { kind: "resources", theme: "design" };
  if (f.includes("pas chez moi") || f.includes("idees de vente")) return { kind: "business" };
  if (f.includes("ressources")) return { kind: "resources", theme: "other" };
  // Un sous-titre (« Batteries — Maison ») est un rayon du thème en cours.
  if (level >= 3 && current.kind === "products") return { ...current, shelf: cleanHeading(heading).slice(0, 80) || null };
  const theme = themeOfHeading(heading);
  if (!theme) unknown.push(`Rubrique du catalogue rangée dans « Autres » : ${cleanHeading(heading)}`);
  return { kind: "products", theme: theme ?? "other", shelf: null };
}

const URL_IN_TEXT = /https?:\/\/[^\s<>"]+/gi;
const isUrlish = (value: string) => /^(https?:\/\/|www\.)/i.test(value.trim()) || /^[\w-]+(\.[\w-]+)+\/?$/.test(value.trim());

/** Une puce du catalogue → nom, lien, description, pour, contre. */
export function readBullet(node: BlockNode): {
  title: string;
  url: string | null;
  description: string | null;
  pros: string[];
  cons: string[];
  notes: string[];
} {
  const text = node.text.replace(/\s+/g, " ").trim();
  const href = node.links?.map((l) => cleanUrl(l.href)).find(Boolean) ?? null;
  const url = href ?? (text.match(URL_IN_TEXT)?.map(cleanUrl).find(Boolean) || null);
  const withoutUrls = text.replace(URL_IN_TEXT, " ").replace(/\s+/g, " ").trim();
  const linkText = node.links?.map((l) => l.text).find((t) => t && !isUrlish(t)) ?? null;
  let title: string;
  if (node.strong) title = node.strong;
  else if (/\s:\s?/.test(withoutUrls) && withoutUrls.split(/\s:\s?/)[0]!.trim()) title = withoutUrls.split(/\s:\s?/)[0]!.trim();
  else if (linkText) title = linkText;
  else title = withoutUrls.split(/\s[—–]\s/)[0]!.trim();
  title = title.replace(/[\s:—–-]+$/, "").slice(0, 200) || siteOf(url) || "Sans titre";
  let description = withoutUrls;
  if (description.startsWith(title)) description = description.slice(title.length);
  else description = description.replace(title, " ");
  description = description
    .replace(/^[\s:—–-]+|[\s:—–-]+$/g, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const pros: string[] = [];
  const cons: string[] = [];
  const notes: string[] = [];
  const visit = (children: BlockNode[]) => {
    for (const child of children) {
      const line = child.text.replace(/\s+/g, " ").trim();
      if (line) {
        const [kind, value] = prosOrCons(line);
        if (value) (kind === "pros" ? pros : kind === "cons" ? cons : notes).push(value);
      }
      visit(child.children);
    }
  };
  visit(node.children);
  return { title, url, description: description || null, pros, cons, notes };
}

const slug = (value: string) =>
  fold(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "x";

const paragraph = (value: string): DocNode => ({ type: "paragraph", content: [{ type: "text", text: value }] });
function bulletDoc(lines: { text: string; url?: string | null }[]): NoteDoc {
  const items: DocNode[] = lines.map((l) => ({
    type: "listItem",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: l.text },
          ...(l.url
            ? [
                { type: "text", text: " " },
                { type: "text", text: l.url, marks: [{ type: "link", attrs: { href: l.url } }] },
              ]
            : []),
        ],
      },
    ],
  }));
  return { type: "doc", content: items.length ? [{ type: "bulletList", content: items }] : [paragraph("")] };
}

/** La page « Projet Homestead » → trouvailles et deux notes. */
export function readCatalogue(
  pageId: string,
  blocks: BlockNode[],
  unknown: string[],
): { finds: PlannedFind[]; notes: PlannedFindNote[]; ignored: number } {
  const key = pageKey(pageId);
  const finds: PlannedFind[] = [];
  const guide: { text: string }[] = [];
  const business: { text: string; url: string | null }[] = [];
  let ignored = 0;
  let mode: Mode = { kind: "skip" };

  const add = (node: BlockNode, kind: FindKind, theme: FindTheme | null, shelf: string | null) => {
    const b = readBullet(node);
    const notes = [b.description, ...b.notes].filter(Boolean).join("\n") || null;
    finds.push({
      externalId: `${key}:${kind}:${slug(b.title)}`,
      title: b.title,
      kind,
      status: "to_review",
      theme,
      shelf,
      url: b.url,
      notes,
      pros: b.pros.join("\n") || null,
      cons: b.cons.join("\n") || null,
      element: null,
    });
  };

  const walk = (list: BlockNode[]) => {
    for (const node of list) {
      if (HEADINGS.has(node.type)) {
        if (node.text) mode = sectionOf(node.text, Number(node.type.slice(-1)), mode, unknown);
        continue;
      }
      if (CONTAINERS.has(node.type)) {
        // Un encadré qui porte son propre texte (« Rooms - Espaces ») n'est qu'un commentaire.
        walk(node.children);
        continue;
      }
      if (node.type === "child_database" || node.type === "child_page" || node.type === "divider") continue;
      const isItem = node.type === "bulleted_list_item" || node.type === "numbered_list_item" || node.type === "to_do";
      if (!node.text) {
        if (!isItem && !["paragraph"].includes(node.type)) ignored++;
        continue;
      }
      switch (mode.kind) {
        case "skip":
          break;
        case "guide":
          guide.push({ text: node.text });
          break;
        case "business": {
          if (!isItem) break;
          const b = readBullet(node);
          business.push({ text: [b.title, b.description].filter(Boolean).join(" — "), url: b.url });
          break;
        }
        case "box":
          if (isItem) {
            const b = readBullet(node);
            add(node, b.url ? "resource" : "idea", b.url ? "design" : null, null);
          }
          break;
        case "ideas":
          if (isItem) add(node, "idea", null, null);
          break;
        case "resources":
          if (isItem) add(node, "resource", mode.theme, null);
          break;
        case "products":
          if (isItem) add(node, "product", mode.theme, mode.shelf);
          break;
      }
    }
  };
  walk(blocks);

  const notes: PlannedFindNote[] = [];
  if (guide.length) {
    notes.push({
      externalId: `${key}:note:guide`,
      title: "Guide esthétique du Homestead",
      category: "Homestead",
      pinned: true,
      body: bulletDoc(guide),
    });
  }
  if (business.length) {
    notes.push({
      externalId: `${key}:note:vente`,
      title: "Idées de vente potentielle",
      category: "Idées business",
      pinned: false,
      body: bulletDoc(business),
    });
  }
  return { finds, notes, ignored };
}

// ── Bases (fonctions pures) ──────────────────────────────────────────────

const EQUIPMENT_STATUSES: Record<string, Exclude<FindStatus, "inbox">> = {
  "a regarder": "to_review",
  shortliste: "shortlisted",
  "pas choisi": "rejected",
  "deja utilise": "owned",
};

export function readEquipmentPage(page: NotionPage, unknown: string[]): PlannedFind {
  const title = (titleOf(page) || "Équipement").slice(0, 200);
  const status = optionNames(property(page, ["Statut", "Status"]))[0];
  const code = status ? EQUIPMENT_STATUSES[fold(status)] : undefined;
  if (status && !code) unknown.push(`Statut d'équipement : ${status}`);
  return {
    externalId: page.id,
    title,
    kind: "product",
    status: code ?? "to_review",
    theme: null,
    shelf: null,
    url: cleanUrl(textOf(property(page, ["URL", "Lien", "Link"], ["url"]))),
    notes: null,
    pros: null,
    cons: null,
    element: relationIds(property(page, ["Catégorie", "Categorie", "Category"], ["relation"]))[0] ?? null,
  };
}

const PLACE_STATUSES: Record<string, ListingStatus> = { idee: "new", "a visiter": "to_visit", shortlist: "favorite", ecarte: "rejected" };

export function readPlacePage(page: NotionPage, unknown: string[]): PlannedPlace {
  const status = optionNames(property(page, ["Statut", "Status"]))[0];
  const code = status ? PLACE_STATUSES[fold(status)] : undefined;
  if (status && !code) unknown.push(`Statut de lieu : ${status}`);
  const resilientTo: Resilience[] = [];
  for (const value of optionNames(property(page, ["Résilient à", "Resilient a", "Résilience"]))) {
    const risk = codeFor(RESILIENCE, value) as Resilience | null;
    if (risk) resilientTo.push(risk);
    else unknown.push(`Risque : ${value}`);
  }
  const settlementName = optionNames(property(page, ["Isolement"]))[0];
  const settlement = settlementName ? (codeFor(SETTLEMENTS, settlementName) as Settlement | null) : null;
  if (settlementName && !settlement) unknown.push(`Isolement : ${settlementName}`);
  const surface = numberOf(property(page, ["Surface terrain", "Surface"]));
  return {
    externalId: page.id,
    title: (titleOf(page) || "Lieu").slice(0, 300),
    country: optionNames(property(page, ["Pays", "Country"]))[0]?.slice(0, 80) ?? (textOf(property(page, ["Pays"])).slice(0, 80) || null),
    status: code ?? "new",
    price: numberOf(property(page, ["Prix", "Price"])),
    surfaceM2: surface !== null && surface >= 1 ? Math.round(surface) : null,
    resilientTo: [...new Set(resilientTo)],
    distance: textOf(property(page, ["Distance Bruxelles + Transport", "Distance"])).slice(0, 200) || null,
    settlement,
    url: cleanUrl(textOf(property(page, ["URL", "Lien", "Link"], ["url"]))),
  };
}

// ── Lecture de Notion ────────────────────────────────────────────────────

export async function buildFindsPlan(client: NotionClient, sources: Partial<FindsSources>): Promise<FindsPlan> {
  const plan: FindsPlan = { finds: [], places: [], notes: [], unknown: [], ignored: 0, duplicates: 0 };
  for (const id of sources.equipments ?? [])
    for (const page of await pagesOf(client, id)) plan.finds.push(readEquipmentPage(page, plan.unknown));
  for (const id of sources.catalogue ?? []) {
    const result = readCatalogue(id, await loadBlockTree(client, id), plan.unknown);
    plan.finds.push(...result.finds);
    plan.notes.push(...result.notes);
    plan.ignored += result.ignored;
  }
  for (const id of sources.places ?? []) for (const page of await pagesOf(client, id)) plan.places.push(readPlacePage(page, plan.unknown));
  // Le même lien cité deux fois (un produit dans deux rubriques) ne fait qu'une trouvaille : la première.
  const seen = new Set<string>();
  plan.finds = plan.finds.filter((f) => {
    const keyOf = f.url ?? `${f.kind}:${fold(f.title)}`;
    if (seen.has(keyOf)) {
      plan.duplicates++;
      return false;
    }
    seen.add(keyOf);
    return true;
  });
  plan.unknown = [...new Set(plan.unknown)].sort();
  return plan;
}

// ── Écriture dans SYLAS ──────────────────────────────────────────────────

export type FindsCounts = { finds: number; places: number; notes: number; existing: number };

/** Écrit le plan, tout ou rien ; ne modifie jamais ce qui a déjà été importé ou ajouté. */
export async function applyFindsPlan(pool: Pool, plan: FindsPlan, actor: Actor = "owner"): Promise<FindsCounts> {
  return withTransaction(pool, async (client) => {
    const known = new Map(
      (
        await client.query<{ external_id: string; id: string; kind: string }>(
          `SELECT external_id, id, kind FROM items WHERE source = $1 AND external_id IS NOT NULL`,
          [NOTION_SOURCE],
        )
      ).rows.map((r) => [pageKey(r.external_id), r]),
    );
    const counts: FindsCounts = { finds: 0, places: 0, notes: 0, existing: 0 };
    const elementOf = async (pageRef: string | null) => {
      const item = pageRef ? known.get(pageRef) : undefined;
      if (!item) return null;
      return (await client.query(`SELECT 1 FROM homestead_elements WHERE item_id = $1`, [item.id])).rowCount ? item.id : null;
    };

    for (const find of plan.finds) {
      if (known.has(pageKey(find.externalId))) {
        counts.existing++;
        continue;
      }
      const result = await createFind(
        client,
        {
          title: find.title,
          notes: find.notes,
          kind: find.kind,
          status: find.status,
          theme: find.theme,
          shelf: find.shelf,
          url: find.url,
          pros: find.pros,
          cons: find.cons,
          elementId: await elementOf(find.element),
        },
        actor,
        { externalId: find.externalId },
      );
      // Un lien déjà ajouté à la main (ou partagé) garde sa fiche : rien n'est écrasé.
      if (result.created) counts.finds++;
      else counts.existing++;
    }
    for (const place of plan.places) {
      if (known.has(pageKey(place.externalId))) {
        counts.existing++;
        continue;
      }
      const { externalId, status, ...input } = place;
      const result = await createListing(client, { ...input, site: siteOf(place.url) }, actor, { externalId, status });
      if (result.created) counts.places++;
      else counts.existing++;
    }
    for (const note of plan.notes) {
      if (known.has(pageKey(note.externalId))) {
        counts.existing++;
        continue;
      }
      const id = await createNote(client, { title: note.title, body: note.body, category: note.category }, actor, {
        externalId: note.externalId,
      });
      if (note.pinned) await updateNote(client, id, { pinned: true }, actor);
      counts.notes++;
    }

    await emitEvent(client, { type: "import.notion_finds_completed", actor, payload: counts });
    await audit(client, {
      actor,
      action: "imports.notion_applied",
      details: { kind: "homestead-finds", ...counts, unknown: plan.unknown.length },
    });
    return counts;
  });
}
