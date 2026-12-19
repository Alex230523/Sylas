import type { Queryable } from "../../lib/db";
import { isModuleEnabled } from "../../lib/modules/settings";
import { addDays, localDate } from "../../lib/time";
import { communicationDigits, findAmountDue, findStructuredCommunication } from "../mail/bill-details";
import { findBillOutflow } from "../mail/bills";
import { addMonths, monthEnd } from "./format";
import { detectSubscriptions } from "./overview";
import { AHEAD_MONTHS, dedupePlanned, payeeKey, project, type PastMovement, type PlannedMovement, type Projection } from "./projection";

/**
 * Prévision des finances par périmètre (plan unique 25) : lit la base et passe la main à
 * `project` (pur). Un périmètre est la casquette d'un budget Actual (perso, club, société) : deux
 * casquettes ne s'additionnent jamais. Les sources :
 * - Actual : solde des comptes du budget (ouverts, hors comptes « hors budget ») au jour de la
 *   dernière synchro, mouvements déjà passés du mois, et mouvements datés après la synchro
 *   (échéances planifiées dans Actual) ;
 * - les factures reçues par mail, avec montant et échéance, ni notées payées ni retrouvées en banque ;
 * - les abonnements détectés (estimés), sauf si Actual annonce déjà le même bénéficiaire.
 */

export type ForecastSource = {
  name: string;
  kind: "budget" | "factures";
  /** Dernière synchro réussie ; null si jamais. */
  syncedAt: Date | null;
  /** En panne (mot de passe refusé, erreur) : ses chiffres sont ceux de sa dernière synchro. */
  broken: boolean;
};

export type PerimeterForecast = {
  id: string;
  /** Les budgets lus du périmètre (pour les catégories et les abonnements de la page Finances). */
  connectorIds: string[];
  label: string;
  color: string | null;
  projection: Projection;
  sources: ForecastSource[];
  /** Une source au moins est en panne : la prévision s'appuie sur des chiffres datés. */
  partial: boolean;
  /** Factures à échéance dont le montant n'a pas pu être lu : non comptées, signalées. */
  billsWithoutAmount: number;
};

export type FinanceForecast =
  | { state: "off" }
  | { state: "empty"; reason: "no_budget" | "never_synced" }
  | {
      state: "ready";
      today: string;
      perimeters: PerimeterForecast[];
      /** Factures dont la casquette n'a aucun budget : jamais versées dans un autre périmètre, seulement comptées ici. */
      unassignedBills: number;
    };

type BudgetRow = {
  id: string;
  name: string;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  status: string;
  last_sync_at: Date | null;
  balance: string;
};

const BROKEN = new Set(["needs_auth", "error"]);

export async function financeForecast(db: Queryable, today = localDate()): Promise<FinanceForecast> {
  if (!(await isModuleEnabled(db, "finances"))) return { state: "off" };
  const budgets = (
    await db.query<BudgetRow>(
      `SELECT c.id, coalesce(c.config->>'budgetName', c.id) AS name, c.context_id, ctx.label AS context_label, ctx.color AS context_color,
              c.status, c.last_sync_at,
              (SELECT coalesce(sum(balance_cents), 0) FROM finance_accounts a WHERE a.connector_id = c.id AND NOT a.closed AND NOT a.off_budget)::text AS balance
         FROM connectors c LEFT JOIN contexts ctx ON ctx.id = c.context_id
        WHERE c.kind = 'actual-budget' AND c.enabled
        ORDER BY (c.context_id = 'perso') DESC NULLS LAST, ctx.label NULLS LAST, c.id`,
    )
  ).rows;
  if (!budgets.length) return { state: "empty", reason: "no_budget" };
  // Un budget jamais lu n'a ni solde ni date : il ne compte pas, il est seulement nommé.
  const synced = budgets.filter((b) => b.last_sync_at);
  if (!synced.length) return { state: "empty", reason: "never_synced" };

  const month = `${today.slice(0, 7)}-01`;
  // Jusqu'à la fin du troisième mois suivant (barres de la page Finances) ; les 30 jours glissants en sont une partie.
  const horizon = monthEnd(addMonths(month, AHEAD_MONTHS));
  const bills = (await isModuleEnabled(db, "mails")) ? await openBills(db, today, horizon) : [];

  const groups = new Map<string, BudgetRow[]>();
  for (const b of budgets) groups.set(b.context_id ?? "", [...(groups.get(b.context_id ?? "") ?? []), b]);

  const perimeters: PerimeterForecast[] = [];
  for (const [id, rows] of groups) {
    const live = rows.filter((b) => b.last_sync_at);
    if (!live.length) continue;
    const asOfOf = (b: BudgetRow) => localDate(b.last_sync_at!);
    const asOf = live.map(asOfOf).sort()[0]!;
    const past: PastMovement[] = [];
    const actual: PlannedMovement[] = [];
    const actualKeys: { key: string; on: string }[] = [];
    const subscriptions: (PlannedMovement & { key: string })[] = [];
    for (const b of live) {
      const own = asOfOf(b);
      const moves = (
        await db.query<{ booked_on: string; amount: string; transfer: boolean; label: string; payee: string | null }>(
          `SELECT t.booked_on::text, t.amount_cents::text AS amount, t.transfer, i.title AS label, coalesce(t.payee, t.imported_payee) AS payee
             FROM finance_transactions t
             JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
             JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id AND NOT a.closed AND NOT a.off_budget
            WHERE t.connector_id = $1 AND NOT t.starting_balance AND t.booked_on >= $2::date AND t.booked_on <= $3::date`,
          [b.id, month, horizon],
        )
      ).rows;
      for (const m of moves) {
        const movement = { on: m.booked_on, amountCents: Number(m.amount), transfer: m.transfer };
        if (m.booked_on <= own) past.push(movement);
        else {
          actual.push({ ...movement, label: m.label, source: "actual", estimated: false });
          if (m.payee) actualKeys.push({ key: payeeKey(m.payee), on: m.booked_on });
        }
      }
      for (const s of await detectSubscriptions(db, b.id, today)) {
        for (const on of occurrences(s.nextOn, s.cadence, own, horizon)) {
          subscriptions.push({
            on,
            amountCents: -s.amountCents,
            label: s.label,
            source: "abonnement",
            transfer: false,
            estimated: true,
            key: payeeKey(s.label),
          });
        }
      }
    }
    const mine = bills.filter((x) => (x.contextId ?? "") === id);
    const counted = mine
      .filter((x) => x.amountCents !== null)
      .map((x) => ({
        // Une facture en retard compte au lendemain de la synchro : elle reste à payer.
        on: x.dueOn > asOf ? x.dueOn : addDays(asOf, 1),
        amountCents: -x.amountCents!,
        label: x.label,
        source: "facture" as const,
        transfer: false,
        estimated: false,
        key: "",
      }));
    const balanceCents = live.reduce((n, b) => n + Number(b.balance), 0);
    const sources: ForecastSource[] = rows.map((b) => ({
      name: b.name,
      kind: "budget",
      syncedAt: b.last_sync_at,
      broken: BROKEN.has(b.status),
    }));
    if (mine.length) {
      const mails = mine.map((x) => x.mailSyncedAt).filter((d): d is Date => d !== null);
      sources.push({
        name: "Factures reçues par mail",
        kind: "factures",
        syncedAt: mails.length ? new Date(Math.min(...mails.map((d) => d.getTime()))) : null,
        broken: mine.some((x) => x.mailBroken),
      });
    }
    perimeters.push({
      id: id || "sans",
      connectorIds: live.map((b) => b.id),
      label: rows[0]!.context_label ?? "Sans casquette",
      color: rows[0]!.context_color,
      projection: project({ today, asOf, balanceCents, past, planned: dedupePlanned(actual, counted, subscriptions, actualKeys) }),
      sources,
      partial: sources.some((s) => s.broken || !s.syncedAt),
      billsWithoutAmount: mine.filter((x) => x.amountCents === null).length,
    });
  }
  const known = new Set(perimeters.map((p) => (p.id === "sans" ? "" : p.id)));
  return { state: "ready", today, perimeters, unassignedBills: bills.filter((x) => !known.has(x.contextId ?? "")).length };
}

/** Les dates d'un abonnement après la synchro et jusqu'à la limite (une échéance déjà passée sans paiement est sautée). */
export function occurrences(nextOn: string, cadence: "mensuel" | "annuel", after: string, until: string): string[] {
  const out: string[] = [];
  let on = nextOn;
  for (let i = 0; i < 24 && on <= until; i++) {
    if (on > after) out.push(on);
    on = cadence === "annuel" ? `${Number(on.slice(0, 4)) + 1}${on.slice(4)}` : shiftMonth(on);
  }
  return out;
}

function shiftMonth(date: string): string {
  const next = addMonths(`${date.slice(0, 7)}-01`, 1);
  const last = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5, 7)), 0)).getUTCDate();
  return `${next.slice(0, 7)}-${String(Math.min(Number(date.slice(8, 10)), last)).padStart(2, "0")}`;
}

type OpenBill = {
  contextId: string | null;
  dueOn: string;
  amountCents: number | null;
  label: string;
  mailSyncedAt: Date | null;
  mailBroken: boolean;
};

/**
 * Factures à échéance d'ici 30 jours (ou en retard de 30 jours au plus), ni notées payées ni
 * retrouvées en banque par leur communication structurée : elles restent à sortir.
 */
async function openBills(db: Queryable, today: string, until: string): Promise<OpenBill[]> {
  const rows = (
    await db.query<{
      item_id: string;
      subject: string | null;
      body_text: string | null;
      received_at: Date;
      due_on: string;
      context_id: string | null;
      status: string;
      last_sync_at: Date | null;
    }>(
      `SELECT m.item_id, m.subject, m.body_text, m.received_at, t.due_on::text, coalesce(i.context_id, c.context_id) AS context_id,
              c.status, c.last_sync_at
         FROM mail_messages m
         JOIN mail_triage t ON t.item_id = m.item_id
         JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL
         JOIN connectors c ON c.id = m.connector_id
        WHERE t.type = 'facture' AND m.folder NOT IN ('spam', 'trash') AND t.due_on BETWEEN $1::date AND $2::date
          AND NOT EXISTS (SELECT 1 FROM mail_bill_payments p WHERE p.mail_item_id = m.item_id)`,
      [addDays(today, -30), until],
    )
  ).rows;
  const out: OpenBill[] = [];
  for (const r of rows) {
    const text = `${r.subject ?? ""}\n${r.body_text ?? ""}`;
    const communication = findStructuredCommunication(text);
    // Déjà passée par la banque (ou planifiée dans Actual avec sa communication) : Actual la compte.
    if (communication && (await findBillOutflow(db, communicationDigits(communication), addDays(localDate(r.received_at), -3)))) continue;
    out.push({
      contextId: r.context_id,
      dueOn: r.due_on,
      amountCents: findAmountDue(text),
      label: r.subject ?? "Facture",
      mailSyncedAt: r.last_sync_at,
      mailBroken: BROKEN.has(r.status),
    });
  }
  return out;
}
