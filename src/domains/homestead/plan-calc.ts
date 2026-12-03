import type { FlowDirection, Network } from "./plan-format";

/**
 * Plan 3D du Homestead (lot 10) : bilans des réseaux, détail pièce par pièce,
 * comparaison des chauffages et échéances d'entretien. Fonctions pures,
 * partagées par le serveur et la page.
 */

export type FlowLite = {
  partId: string;
  network: Network;
  direction: FlowDirection;
  perDay: number;
  capacity: number | null;
  /** Valeur lue dans Home Assistant (même unité que `perDay`), quand elle existe. */
  real?: number | null;
};

export type PartLite = { id: string; name: string; kind: string; parentId: string | null; level: number };

export type NetworkTotals = {
  produce: number;
  consume: number;
  /** Capacité de stockage (batterie, citernes). */
  capacity: number;
  /** Production moins consommation, par jour. */
  balance: number;
  /** Jours tenus sur les réserves quand on consomme plus qu'on ne produit (null = pas de déficit ou pas de réserve). */
  autonomyDays: number | null;
  /** Part de la consommation couverte par la production du homestead (%). */
  coveragePct: number | null;
};

const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

export function networkTotals(flows: FlowLite[], network: Network): NetworkTotals {
  const mine = flows.filter((f) => f.network === network);
  const produce = mine.filter((f) => f.direction === "produce").reduce((s, f) => s + f.perDay, 0);
  const consume = mine.filter((f) => f.direction === "consume").reduce((s, f) => s + f.perDay, 0);
  const capacity = mine.filter((f) => f.direction === "store").reduce((s, f) => s + (f.capacity ?? 0), 0);
  const deficit = consume - produce;
  return {
    produce: round(produce),
    consume: round(consume),
    capacity: round(capacity),
    balance: round(produce - consume),
    autonomyDays: deficit > 0 && capacity > 0 ? Math.floor(capacity / deficit) : null,
    coveragePct: consume > 0 ? Math.min(100, Math.round((produce / consume) * 100)) : null,
  };
}

export type PartBreakdown = {
  partId: string;
  name: string;
  consume: number;
  produce: number;
  /** Pour un bâtiment : ses pièces, rangées par niveau (le bâtiment lui-même compte comme « Parties communes »). */
  levels?: { level: number; rooms: { partId: string; name: string; consume: number; produce: number }[] }[];
};

/**
 * Consommation et production d'un réseau par partie : les pièces remontent à
 * leur bâtiment, et le détail d'un bâtiment se lit niveau par niveau.
 */
export function breakdownByPart(flows: FlowLite[], parts: PartLite[], network: Network): PartBreakdown[] {
  const sums = new Map<string, { consume: number; produce: number }>();
  for (const f of flows) {
    if (f.network !== network || f.direction === "store") continue;
    const cur = sums.get(f.partId) ?? { consume: 0, produce: 0 };
    cur[f.direction] += f.perDay;
    sums.set(f.partId, cur);
  }
  const top = parts.filter((p) => !p.parentId);
  const rows: PartBreakdown[] = [];
  for (const p of top) {
    const own = sums.get(p.id) ?? { consume: 0, produce: 0 };
    const rooms = parts.filter((r) => r.parentId === p.id);
    let consume = own.consume;
    let produce = own.produce;
    const levels = new Map<number, { partId: string; name: string; consume: number; produce: number }[]>();
    for (const r of rooms) {
      const s = sums.get(r.id) ?? { consume: 0, produce: 0 };
      consume += s.consume;
      produce += s.produce;
      const list = levels.get(r.level) ?? [];
      list.push({ partId: r.id, name: r.name, consume: round(s.consume), produce: round(s.produce) });
      levels.set(r.level, list);
    }
    if (consume === 0 && produce === 0) continue;
    const row: PartBreakdown = { partId: p.id, name: p.name, consume: round(consume), produce: round(produce) };
    if (rooms.length) {
      if (own.consume || own.produce) {
        const list = levels.get(0) ?? [];
        list.push({ partId: p.id, name: "Parties communes", consume: round(own.consume), produce: round(own.produce) });
        levels.set(0, list);
      }
      row.levels = [...levels.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([level, list]) => ({ level, rooms: list.sort((a, b) => b.consume - a.consume || a.name.localeCompare(b.name, "fr")) }));
    }
    rows.push(row);
  }
  return rows.sort((a, b) => b.consume - a.consume || b.produce - a.produce || a.name.localeCompare(b.name, "fr"));
}

// ── Chauffage ─────────────────────────────────────────────────────────

/** Besoin de chaleur d'une maison bien isolée, par m² chauffé et par an (estimation tant qu'Alex ne saisit rien). */
export const HEAT_KWH_PER_M2 = 60;

export function estimateHeatNeed(heatedM2: number): number {
  return Math.round(heatedM2 * HEAT_KWH_PER_M2);
}

export type HeatOptionInput = {
  id: string;
  name: string;
  installCents: number;
  efficiency: number;
  freeShare: number;
  energyPriceCents: number;
};

export type HeatComparison = {
  id: string;
  name: string;
  /** Énergie achetée ou brûlée par an (kWh). */
  inputKwh: number;
  yearlyCents: number;
  /** Achat plus dix ans d'énergie. */
  tenYearCents: number;
};

export function compareHeatOptions(options: HeatOptionInput[], needKwh: number): HeatComparison[] {
  return options
    .map((o) => {
      const inputKwh = Math.round((needKwh * (1 - o.freeShare / 100)) / o.efficiency);
      const yearlyCents = Math.round(inputKwh * o.energyPriceCents);
      return { id: o.id, name: o.name, inputKwh, yearlyCents, tenYearCents: o.installCents + yearlyCents * 10 };
    })
    .sort((a, b) => a.tenYearCents - b.tenYearCents || a.name.localeCompare(b.name, "fr"));
}

// ── Entretien ─────────────────────────────────────────────────────────

export type CalendarRule = { everyDays: number; months: number[]; lastDoneOn: string | null; createdOn: string };

/**
 * Une règle au calendrier est due quand son délai est passé depuis la dernière
 * fois (ou depuis sa création) et que le mois en cours fait partie de sa saison.
 */
export function calendarDue(rule: CalendarRule, today: string): boolean {
  const month = Number(today.slice(5, 7));
  if (rule.months.length && !rule.months.includes(month)) return false;
  if (!rule.lastDoneOn) return true;
  const elapsed = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${rule.lastDoneOn}T12:00:00Z`)) / 86_400_000);
  return elapsed >= rule.everyDays;
}

/** Hors limites ? (une valeur illisible n'est jamais une alerte : le capteur est peut-être débranché). */
export function outOfRange(value: string | number | null | undefined, min: number | null, max: number | null): boolean | null {
  const n = typeof value === "number" ? value : value === null || value === undefined ? NaN : Number(String(value).replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return (min !== null && n < min) || (max !== null && n > max);
}

/** « tous les 7 jours · mai à septembre » */
export function cadenceLabel(everyDays: number, months: number[]): string {
  const base =
    everyDays === 1
      ? "chaque jour"
      : everyDays === 7
        ? "chaque semaine"
        : everyDays === 30 || everyDays === 31
          ? "chaque mois"
          : everyDays === 365
            ? "chaque année"
            : `tous les ${everyDays} jours`;
  if (!months.length) return base;
  const names = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const sorted = [...months].sort((a, b) => a - b);
  const contiguous = sorted.every((m, i) => i === 0 || m === sorted[i - 1]! + 1);
  const span =
    contiguous && sorted.length > 2
      ? `${names[sorted[0]! - 1]} à ${names[sorted[sorted.length - 1]! - 1]}`
      : sorted.map((m) => names[m - 1]).join(", ");
  return `${base} · ${span}`;
}

/** « entre 7 et 7,6 », « au-dessus de 28 », « au moins 20 » */
export function rangeLabel(min: number | null, max: number | null, unit = ""): string {
  const f = (n: number) => `${n.toLocaleString("fr-BE")}${unit ? ` ${unit}` : ""}`;
  if (min !== null && max !== null) return `entre ${f(min)} et ${f(max)}`;
  if (min !== null) return `au moins ${f(min)}`;
  return `au plus ${f(max!)}`;
}

// ── Moments du projet ─────────────────────────────────────────────────

/** Ce que la scène montre : aujourd'hui (le reste en fantôme), jusqu'à une phase, ou tout le projet. */
export type Moment = "today" | "all" | number;
export type PartDisplay = "normal" | "ghost" | "hidden";

type DisplayPart = { id: string; parentId: string | null; space: { status: string; phase: number } | null };

/**
 * Apparence de chaque partie selon le moment choisi. Une partie sans espace
 * (une haie, une allée) existe déjà ; une pièce sans espace suit son bâtiment.
 */
export function partDisplay(parts: DisplayPart[], moment: Moment): Record<string, PartDisplay> {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const of = (p: DisplayPart): PartDisplay => {
    const space = p.space ?? (p.parentId ? (byId.get(p.parentId)?.space ?? null) : null);
    if (moment === "all" || !space || space.status === "done") return "normal";
    if (moment === "today") return "ghost";
    return space.phase <= moment ? "normal" : "hidden";
  };
  return Object.fromEntries(parts.map((p) => [p.id, of(p)]));
}
