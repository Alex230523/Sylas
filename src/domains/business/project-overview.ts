import { docText, type DocNode, type NoteDoc } from "../notes/doc";

/**
 * Ce que la page d'un projet ajoute à ses blocs d'origine (24 décembre 2026) : la feuille de route lue dans
 * une note, les versements par mois et la santé technique. Tout est calculé, sans base : importable partout.
 */

// ── Feuille de route ─────────────────────────────────────────────────────────────────────────

export const ROADMAP_STATES = ["doing", "done", "idea"] as const;
export type RoadmapState = (typeof ROADMAP_STATES)[number];
export const ROADMAP_LABELS: Record<RoadmapState, string> = { done: "Livré", doing: "En cours", idea: "Idée" };
/** Le titre de la note qui tient la feuille de route d'un projet. */
export const ROADMAP_NOTE_TITLE = "Feuille de route";

export type RoadmapItem = { title: string; state: RoadmapState };

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

export function isRoadmapTitle(title: string): boolean {
  return plain(title) === plain(ROADMAP_NOTE_TITLE);
}

/** Le titre d'une partie de la note : « Livré », « En cours », « Idées » (ou « À venir »). */
function stateOfHeading(text: string): RoadmapState | null {
  const t = plain(text);
  if (/^(livre|fait|termine)/.test(t)) return "done";
  if (/^en cours/.test(t)) return "doing";
  if (/^(idee|a venir|plus tard|envie)/.test(t)) return "idea";
  return null;
}

/**
 * Lit la feuille de route dans une note : trois titres (« En cours », « Livré », « Idées ») et, sous chacun,
 * une liste. Une case cochée sous « En cours » compte comme livrée. Ce qui précède le premier titre reconnu
 * (une phrase d'introduction) est ignoré.
 */
export function parseRoadmap(doc: NoteDoc, limit = 30): RoadmapItem[] {
  const items: RoadmapItem[] = [];
  let state: RoadmapState | null = null;
  const add = (node: DocNode, current: RoadmapState) => {
    const checked = node.type === "taskItem" && node.attrs?.checked === true;
    // Le texte de la ligne seule : une sous-liste a ses propres lignes.
    const own: DocNode = { ...node, content: (node.content ?? []).filter((c) => !/List$/.test(c.type)) };
    const title = docText(own)
      .replace(/^\[[ x]\]\s*/, "")
      .split("\n")[0]!
      .trim();
    if (title) items.push({ title: title.slice(0, 160), state: checked && current === "doing" ? "done" : current });
  };
  for (const node of doc.content ?? []) {
    if (node.type === "heading") {
      state = stateOfHeading(docText(node));
      continue;
    }
    if (!state) continue;
    if (node.type === "bulletList" || node.type === "orderedList" || node.type === "taskList") {
      for (const item of node.content ?? []) add(item, state);
    } else if (node.type === "paragraph") add(node, state);
  }
  // En cours d'abord, puis livré, puis les idées ; l'ordre de la note à l'intérieur de chaque état.
  return ROADMAP_STATES.flatMap((s) => items.filter((i) => i.state === s)).slice(0, limit);
}

// ── Versements par mois ──────────────────────────────────────────────────────────────────────

export type MonthTotal = { month: string; label: string; totalEur: number; current: boolean };

const MONTH_LABEL = new Intl.DateTimeFormat("fr-BE", { month: "short", timeZone: "UTC" });

/** Les `months` derniers mois, du plus ancien au mois en cours, avec le brut versé chaque mois (zéro compris). */
export function monthlyTotals(lines: readonly { paidOn: string; grossEur: number }[], today: string, months = 12): MonthTotal[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return Array.from({ length: months }, (_, i) => {
    const index = year * 12 + (month - 1) - (months - 1 - i);
    const key = `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
    const total = lines.filter((l) => l.paidOn.startsWith(key)).reduce((sum, l) => sum + l.grossEur, 0);
    return {
      month: key,
      label: MONTH_LABEL.format(new Date(`${key}-15T12:00:00Z`)),
      totalEur: Math.round(total * 100) / 100,
      current: i === months - 1,
    };
  });
}

// ── Santé technique ──────────────────────────────────────────────────────────────────────────

export type TechTone = "ok" | "warn" | "late" | "unknown";
export type TechLine = { key: string; label: string; value: string; detail: string | null; tone: TechTone; href: string | null };

/** Au-delà, une lecture du hub n'est plus « à jour » : l'application n'a rien envoyé depuis plus d'un jour. */
const HUB_STALE_HOURS = 26;

/**
 * Ce que SYLAS sait de l'état technique d'un projet, sans rien inventer : la lecture du méga hub, la dernière
 * version et le dernier commit lus sur GitHub, les échecs des Actions. La disponibilité et les sauvegardes
 * n'y sont pas : aucune application ne les envoie aujourd'hui.
 */
export function techHealth(
  input: {
    hub: { label: string; status: string; lastSuccessAt: Date | null }[];
    repo: {
      name: string;
      read: boolean;
      failures: number;
      lastRelease: { title: string; url: string; at: Date } | null;
      lastCommit: { title: string; url: string; at: Date } | null;
    } | null;
  },
  now: Date,
  ago: (date: Date) => string,
): TechLine[] {
  const lines: TechLine[] = [];
  for (const app of input.hub) {
    const hours = app.lastSuccessAt ? (now.getTime() - app.lastSuccessAt.getTime()) / 3_600_000 : null;
    const failing = app.status === "error" || app.status === "needs_auth";
    lines.push({
      key: `hub:${app.label}`,
      label: `Lecture de ${app.label}`,
      value: failing ? "En panne" : hours === null ? "Jamais lue" : hours > HUB_STALE_HOURS ? "En retard" : "À jour",
      detail: app.lastSuccessAt ? `dernière lecture ${ago(app.lastSuccessAt)}` : "aucune lecture réussie",
      tone: failing ? "late" : hours === null ? "unknown" : hours > HUB_STALE_HOURS ? "warn" : "ok",
      href: "/reglages/hub",
    });
  }
  const repo = input.repo;
  if (repo) {
    if (!repo.read) {
      lines.push({ key: "repo", label: "Dépôt GitHub", value: "Pas encore lu", detail: repo.name, tone: "unknown", href: null });
    } else {
      lines.push({
        key: "release",
        label: "Dernière version",
        value: repo.lastRelease?.title ?? "Aucune publiée",
        detail: repo.lastRelease ? ago(repo.lastRelease.at) : repo.name,
        tone: repo.lastRelease ? "ok" : "unknown",
        href: repo.lastRelease?.url ?? null,
      });
      lines.push({
        key: "commit",
        label: "Dernier commit",
        value: repo.lastCommit ? ago(repo.lastCommit.at) : "Aucun lu",
        detail: repo.lastCommit?.title ?? null,
        tone: repo.lastCommit ? "ok" : "unknown",
        href: repo.lastCommit?.url ?? null,
      });
      lines.push({
        key: "ci",
        label: "Vérifications GitHub (7 jours)",
        value: repo.failures ? `${repo.failures} échec${repo.failures > 1 ? "s" : ""}` : "Aucun échec",
        detail: null,
        tone: repo.failures ? "late" : "ok",
        href: null,
      });
    }
  }
  return lines;
}
