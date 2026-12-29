import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { patchOf } from "../../lib/patch";
import { localDate } from "../../lib/time";
import { formatCents } from "../finances/format";
import { monthBudget, personalBudgetIds } from "../finances/overview";
import { realEstateWorth } from "../finances/properties";
import { personalContextId } from "../travel/places";
import { elapsedPercent, paceOf, type ObjectiveCard, type Pace } from "./format";

/**
 * Objectifs de finance (ADR 0077) : épargne visée, apport pour un achat,
 * patrimoine net cible, budget à tenir. Où en est un objectif se lit dans ce
 * que Finances sait déjà :
 *
 * - épargne et apport : les soldes des comptes rattachés ; sans compte, un
 *   montant tenu à la main ;
 * - patrimoine net : les comptes des budgets personnels, plus l'immobilier
 *   (valeur moins prêt), comme sur la page Finances ;
 * - budget : les dépenses du mois en cours des budgets personnels, face au
 *   plafond fixé ou, à défaut, à ce qui est budgété dans Actual.
 *
 * Un événement dit qu'un objectif a changé et sa sorte, jamais un montant, un
 * titre ni un nom de compte.
 */
export const FINANCE_KINDS = {
  savings: "Épargne visée",
  down_payment: "Apport pour un achat",
  net_worth: "Patrimoine net cible",
  budget: "Budget à tenir",
} as const;
export type FinanceKind = keyof typeof FINANCE_KINDS;
export const FINANCE_KIND_IDS = Object.keys(FINANCE_KINDS) as [FinanceKind, ...FinanceKind[]];

export const FINANCE_STATUSES = { active: "En cours", achieved: "Atteint", abandoned: "Abandonné" } as const;
export type FinanceStatus = keyof typeof FINANCE_STATUSES;
const STATUS_IDS = Object.keys(FINANCE_STATUSES) as [FinanceStatus, ...FinanceStatus[]];

export type FinanceGoal = {
  id: string;
  title: string;
  notes: string | null;
  kind: FinanceKind;
  status: FinanceStatus;
  startsOn: string;
  targetOn: string | null;
  achievedOn: string | null;
  targetCents: number | null;
  baselineCents: number;
  manualCents: number | null;
  /** Le bien pour lequel on épargne, quand il existe encore. */
  propertyId: string | null;
  propertyName: string | null;
  /** Les comptes rattachés (épargne, apport). */
  accounts: { connectorId: string; remoteId: string; name: string }[];
  /** D'où vient le montant actuel. */
  source: "accounts" | "manual" | "net_worth" | "budget";
  /** Où on en est, en centimes ; `null` quand rien ne se lit (budget sans mois lu). */
  currentCents: number | null;
  /** Budget : le plafond retenu (fixé, sinon budgété dans Actual). Autres sortes : le montant visé. */
  ceilingCents: number | null;
  /** Patrimoine : la part des comptes et celle de l'immobilier. */
  breakdown: { accountsCents: number; estateCents: number } | null;
  /** Part atteinte, 0 à 100 (budget : part du plafond dépensée, peut dépasser 100). */
  percent: number | null;
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const euros = z.number().min(0).max(1_000_000_000);
const cents = (value: number | null | undefined) => (value === null || value === undefined ? null : Math.round(value * 100));
const num = (value: string | null) => (value === null ? null : Number(value));

const accountRef = z.object({ connectorId: z.string().min(1).max(100), remoteId: z.string().min(1).max(100) });

const financeShape = z.object({
  title: z.string().trim().min(1, "titre requis").max(200),
  notes: text(2000),
  kind: z.enum(FINANCE_KIND_IDS),
  status: z.enum(STATUS_IDS).default("active"),
  /** Vide : aujourd'hui. */
  startsOn: localDaySchema.nullish(),
  targetOn: localDaySchema.nullish(),
  /** Montant visé en euros (budget : plafond du mois, facultatif). */
  target: euros.nullish(),
  /** Montant tenu à la main, en euros. */
  manual: euros.nullish(),
  accounts: z.array(accountRef).max(20).default([]),
  propertyId: z.uuid().nullish(),
});
export const financeInputSchema = financeShape;
// La sorte ne change pas : chaque sorte se mesure à sa façon.
export const financePatchSchema = patchOf(financeShape.omit({ kind: true }));

type Row = {
  item_id: string;
  title: string;
  summary: string | null;
  kind: FinanceKind;
  status: FinanceStatus;
  starts_on: string;
  target_on: string | null;
  achieved_on: string | null;
  target_cents: string | null;
  baseline_cents: string;
  manual_cents: string | null;
  property_id: string | null;
  property_title: string | null;
};

const SELECT = `SELECT g.item_id, i.title, i.summary, g.kind, g.status, g.starts_on::text, g.target_on::text, g.achieved_on::text,
       g.target_cents::text, g.baseline_cents::text, g.manual_cents::text, pi.id AS property_id, pi.title AS property_title
  FROM finance_goals g
  JOIN items i ON i.id = g.item_id AND i.archived_at IS NULL
  LEFT JOIN items pi ON pi.id = g.property_id AND pi.archived_at IS NULL`;

type AccountRow = { goal_id: string; connector_id: string; remote_id: string; name: string; balance_cents: string };

/** Ce que Finances sait aujourd'hui, lu une fois pour tous les objectifs qui en ont besoin. */
type Readings = {
  netWorth: { accountsCents: number; estateCents: number } | null;
  budget: { spentCents: number; budgetedCents: number } | null;
};

async function readings(db: Queryable, kinds: ReadonlySet<FinanceKind>, today: string): Promise<Readings> {
  const result: Readings = { netWorth: null, budget: null };
  if (!kinds.has("net_worth") && !kinds.has("budget")) return result;
  const personal = await personalBudgetIds(db);
  if (kinds.has("net_worth")) {
    const total = (
      await db.query<{ total: string }>(
        `SELECT coalesce(sum(balance_cents), 0)::text AS total FROM finance_accounts WHERE connector_id = ANY($1::text[])`,
        [personal],
      )
    ).rows[0]!.total;
    const estate = await realEstateWorth(db, today);
    // Ni budget lu ni bien possédé : il n'y a rien à additionner, et « 0 € » serait un chiffre inventé.
    result.netWorth =
      personal.length === 0 && estate.properties === 0 ? null : { accountsCents: Number(total), estateCents: estate.equityCents };
  }
  if (kinds.has("budget")) {
    const month = `${today.slice(0, 7)}-01`;
    let spent = 0;
    let budgeted = 0;
    let lines = 0;
    for (const connectorId of personal) {
      for (const line of await monthBudget(db, connectorId, month)) {
        if (line.income) continue;
        lines += 1;
        // Dans Actual une dépense est négative ; un remboursement la réduit.
        spent -= line.spentCents;
        budgeted += line.budgetedCents;
      }
    }
    result.budget = lines > 0 ? { spentCents: Math.max(0, spent), budgetedCents: budgeted } : null;
  }
  return result;
}

/** Part du chemin parcourue entre le montant de départ et le montant visé, 0 à 100. */
export function progressPercent(currentCents: number, baselineCents: number, targetCents: number): number {
  if (currentCents >= targetCents) return 100;
  const span = targetCents - baselineCents;
  // Départ déjà au-dessus de la cible (puis retombé) : la part du montant visé.
  if (span <= 0) return Math.max(0, Math.round((currentCents / targetCents) * 100));
  return Math.max(0, Math.min(100, Math.round(((currentCents - baselineCents) / span) * 100)));
}

function toGoal(r: Row, accounts: AccountRow[], read: Readings): FinanceGoal {
  const target = num(r.target_cents);
  const base = {
    id: r.item_id,
    title: r.title,
    notes: r.summary,
    kind: r.kind,
    status: r.status,
    startsOn: r.starts_on,
    targetOn: r.target_on,
    achievedOn: r.achieved_on,
    targetCents: target,
    baselineCents: Number(r.baseline_cents),
    manualCents: num(r.manual_cents),
    propertyId: r.property_id,
    propertyName: r.property_title,
    accounts: accounts.map((a) => ({ connectorId: a.connector_id, remoteId: a.remote_id, name: a.name })),
  };
  if (r.kind === "budget") {
    const ceiling = target ?? (read.budget && read.budget.budgetedCents > 0 ? read.budget.budgetedCents : null);
    const current = read.budget?.spentCents ?? null;
    return {
      ...base,
      source: "budget",
      currentCents: current,
      ceilingCents: ceiling,
      breakdown: null,
      percent: current !== null && ceiling ? Math.round((current / ceiling) * 100) : null,
    };
  }
  let source: FinanceGoal["source"] = "manual";
  let current: number | null = base.manualCents ?? 0;
  let breakdown: FinanceGoal["breakdown"] = null;
  if (r.kind === "net_worth") {
    source = "net_worth";
    breakdown = read.netWorth;
    current = read.netWorth ? read.netWorth.accountsCents + read.netWorth.estateCents : null;
  } else if (accounts.length > 0) {
    source = "accounts";
    current = accounts.reduce((sum, a) => sum + Number(a.balance_cents), 0);
  }
  return {
    ...base,
    source,
    currentCents: current,
    ceilingCents: target,
    breakdown,
    percent: r.status === "achieved" ? 100 : current !== null && target ? progressPercent(current, base.baselineCents, target) : null,
  };
}

async function load(db: Queryable, rows: Row[], today: string): Promise<FinanceGoal[]> {
  if (rows.length === 0) return [];
  const accounts = (
    await db.query<AccountRow>(
      `SELECT ga.goal_id, ga.connector_id, ga.remote_id, a.name, a.balance_cents::text
         FROM finance_goal_accounts ga JOIN finance_accounts a ON a.connector_id = ga.connector_id AND a.remote_id = ga.remote_id
        WHERE ga.goal_id = ANY($1::uuid[]) ORDER BY a.name`,
      [rows.map((r) => r.item_id)],
    )
  ).rows;
  const read = await readings(db, new Set(rows.filter((r) => r.status === "active").map((r) => r.kind)), today);
  return rows.map((r) =>
    toGoal(
      r,
      accounts.filter((a) => a.goal_id === r.item_id),
      read,
    ),
  );
}

/** Tous les objectifs de finance : en cours d'abord, puis par échéance. */
export async function listFinanceGoals(db: Queryable, today = localDate()): Promise<FinanceGoal[]> {
  const rows = (
    await db.query<Row>(
      `${SELECT} ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'achieved' THEN 1 ELSE 2 END, g.target_on NULLS LAST, i.created_at LIMIT 500`,
    )
  ).rows;
  return load(db, rows, today);
}

export async function getFinanceGoal(db: Queryable, id: string, today = localDate()): Promise<FinanceGoal | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const rows = (await db.query<Row>(`${SELECT} WHERE g.item_id = $1`, [id])).rows;
  return (await load(db, rows, today))[0] ?? null;
}

const changed = (db: Queryable, actor: Actor, itemId: string, action: "created" | "updated" | "removed", kind: FinanceKind) =>
  emitEvent(db, { type: "objective.finance_changed", actor, itemId, payload: { action, kind } });

async function setAccounts(db: Queryable, goalId: string, accounts: readonly z.infer<typeof accountRef>[]): Promise<void> {
  await db.query(`DELETE FROM finance_goal_accounts WHERE goal_id = $1`, [goalId]);
  for (const account of accounts) {
    const known = (
      await db.query(`SELECT 1 FROM finance_accounts WHERE connector_id = $1 AND remote_id = $2`, [account.connectorId, account.remoteId])
    ).rowCount;
    if (!known) throw new AppError("INVALID_INPUT", "ce compte n'existe pas (ou plus) dans Finances");
    await db.query(`INSERT INTO finance_goal_accounts (goal_id, connector_id, remote_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [
      goalId,
      account.connectorId,
      account.remoteId,
    ]);
  }
}

export async function createFinanceGoal(
  db: Queryable,
  input: z.input<typeof financeInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = financeInputSchema.parse(input);
  const startsOn = data.startsOn ?? today;
  if (data.targetOn && data.targetOn < startsOn) throw new AppError("INVALID_INPUT", "l'échéance doit suivre le début");
  if (data.kind !== "budget" && !data.target) throw new AppError("INVALID_INPUT", "montant visé requis");
  if (data.kind !== "down_payment" && data.propertyId) throw new AppError("INVALID_INPUT", "un bien ne se rattache qu'à un apport");
  const measured = data.kind === "savings" || data.kind === "down_payment";
  if (!measured && data.accounts.length > 0)
    throw new AppError("INVALID_INPUT", "des comptes ne se rattachent qu'à une épargne ou un apport");
  return withTransaction(db, async (client) => {
    if (data.propertyId) {
      const property = (
        await client.query(`SELECT 1 FROM properties p JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL WHERE p.item_id = $1`, [
          data.propertyId,
        ])
      ).rowCount;
      if (!property) throw new AppError("INVALID_INPUT", "ce bien n'existe pas (ou plus)");
    }
    const item = await createItem(
      client,
      {
        kind: "finance_goal",
        title: data.title,
        summary: data.notes,
        contextId: await personalContextId(client),
        metadata: { module: "hall-of-fame" },
      },
      actor,
    );
    const achievedOn = data.status === "achieved" ? (today < startsOn ? startsOn : today) : null;
    await client.query(
      `INSERT INTO finance_goals (item_id, kind, status, starts_on, target_on, achieved_on, target_cents, manual_cents, property_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        item.id,
        data.kind,
        data.status,
        startsOn,
        data.targetOn ?? null,
        achievedOn,
        cents(data.target),
        measured ? cents(data.manual) : null,
        data.propertyId ?? null,
      ],
    );
    if (measured) await setAccounts(client, item.id, data.accounts);
    // Le point de départ : où en est le montant le jour où l'objectif est fixé.
    const goal = (await getFinanceGoal(client, item.id, today))!;
    if (data.kind !== "budget")
      await client.query(`UPDATE finance_goals SET baseline_cents = $2 WHERE item_id = $1`, [item.id, goal.currentCents ?? 0]);
    await changed(client, actor, item.id, "created", data.kind);
    return item.id;
  });
}

async function lock(db: Queryable, id: string, today: string): Promise<FinanceGoal> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "objectif introuvable");
  const locked = (
    await db.query(
      `SELECT 1 FROM finance_goals g JOIN items i ON i.id = g.item_id AND i.archived_at IS NULL WHERE g.item_id = $1 FOR UPDATE OF g`,
      [id],
    )
  ).rowCount;
  if (!locked) throw new AppError("NOT_FOUND", "objectif introuvable");
  return (await getFinanceGoal(db, id, today))!;
}

export async function updateFinanceGoal(
  db: Queryable,
  id: string,
  patch: z.input<typeof financePatchSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = financePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = await lock(client, id, today);
    if (data.title !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.title !== undefined ? { title: data.title } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const measured = current.kind === "savings" || current.kind === "down_payment";
    if (data.accounts !== undefined && data.accounts.length > 0 && !measured) {
      throw new AppError("INVALID_INPUT", "des comptes ne se rattachent qu'à une épargne ou un apport");
    }
    if (data.propertyId && current.kind !== "down_payment") throw new AppError("INVALID_INPUT", "un bien ne se rattache qu'à un apport");
    const status = data.status ?? current.status;
    const startsOn = data.startsOn ?? current.startsOn;
    const targetOn = data.targetOn !== undefined ? (data.targetOn ?? null) : current.targetOn;
    if (targetOn && targetOn < startsOn) throw new AppError("INVALID_INPUT", "l'échéance doit suivre le début");
    const target = data.target !== undefined ? cents(data.target) : current.targetCents;
    if (current.kind !== "budget" && !target) throw new AppError("INVALID_INPUT", "montant visé requis");
    const achievedOn = status === "achieved" ? (current.achievedOn ?? (today < startsOn ? startsOn : today)) : null;
    await client.query(
      `UPDATE finance_goals SET status = $2, starts_on = $3, target_on = $4, achieved_on = $5, target_cents = $6, manual_cents = $7,
              property_id = CASE WHEN $8::boolean THEN $9::uuid ELSE property_id END
        WHERE item_id = $1`,
      [
        id,
        status,
        startsOn,
        targetOn,
        achievedOn,
        target,
        data.manual !== undefined ? cents(data.manual) : current.manualCents,
        data.propertyId !== undefined,
        data.propertyId ?? null,
      ],
    );
    if (data.accounts !== undefined && measured) await setAccounts(client, id, data.accounts);
    await changed(client, actor, id, "updated", current.kind);
  });
}

export async function removeFinanceGoal(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const current = await lock(client, id, localDate());
    await archiveItem(client, id, actor);
    await changed(client, actor, id, "removed", current.kind);
  });
}

/** Ce qui se lit d'un coup d'œil : « 12 000,00 € sur 20 000,00 € », « 800,00 € dépensés sur 1 200,00 € ». */
export function financeDetail(goal: FinanceGoal): string {
  // Un objectif clos ne se relit plus : on rappelle ce qui était visé.
  if (goal.status !== "active" && goal.kind !== "savings" && goal.kind !== "down_payment") {
    return goal.targetCents ? `visé : ${formatCents(goal.targetCents)}` : "sans plafond fixé";
  }
  if (goal.currentCents === null) return goal.kind === "budget" ? "pas de budget lu ce mois-ci" : "pas encore de comptes lus";
  if (goal.kind === "budget") {
    return goal.ceilingCents
      ? `${formatCents(goal.currentCents)} dépensés sur ${formatCents(goal.ceilingCents)}`
      : `${formatCents(goal.currentCents)} dépensés, sans plafond`;
  }
  return `${formatCents(goal.currentCents)} sur ${formatCents(goal.targetCents ?? 0)}`;
}

/**
 * Le rythme d'un budget : la part du plafond dépensée face à la part du mois
 * écoulée. Dépassé, il est « en retard » ; il n'est jamais « en avance ».
 */
export function budgetPace(percent: number, today: string): { pace: Pace; label: string } {
  const start = `${today.slice(0, 7)}-01`;
  const next = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1)).toISOString().slice(0, 10);
  if (percent > 100) return { pace: "behind", label: "Dépassé" };
  if (percent > elapsedPercent(start, next, today) + 5) return { pace: "behind", label: "Trop vite" };
  return { pace: "on_track", label: "Dans le budget" };
}

/** La carte d'un objectif de finance pour l'aperçu. */
export function financeCard(goal: FinanceGoal, today: string): ObjectiveCard {
  const base = {
    id: goal.id,
    area: "finance" as const,
    title: goal.title,
    href: `/objectifs/finance#objectif-${goal.id}`,
    origin: FINANCE_KINDS[goal.kind],
    detail: financeDetail(goal),
    startsOn: goal.startsOn,
    endsOn: goal.targetOn,
    status: goal.status,
  };
  if (goal.status !== "active") return { ...base, percent: goal.percent, pace: goal.status === "achieved" ? "done" : null };
  if (goal.kind === "budget") {
    if (goal.percent === null) return { ...base, percent: null, pace: null };
    const { pace, label } = budgetPace(goal.percent, today);
    return { ...base, percent: Math.min(100, goal.percent), pace, paceLabel: label };
  }
  return { ...base, percent: goal.percent, pace: goal.percent === null ? null : paceOf(goal.percent, goal.startsOn, goal.targetOn, today) };
}
