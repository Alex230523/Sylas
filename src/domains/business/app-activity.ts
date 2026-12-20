import type { Queryable } from "../../lib/db";
import { quarterBars, type QuarterBar, type SupportRequest } from "./app-activity-rules";

/**
 * Plan unique 33 : les lectures de l'activité d'un projet-application (Prêt d'abord) — revenus de la
 * société par trimestre (Finances), demandes d'aide (méga hub), dépôt GitHub. Lecture seule : SYLAS
 * ne ferme, ne fusionne, ne relance rien d'ici.
 */

export type CompanyRevenue = {
  /** Les budgets d'Actual rangés sous la casquette ; vide = société pas reliée à Finances. */
  budgets: string[];
  year: number;
  quarters: QuarterBar[];
  /** Rentrées de l'année jusqu'à aujourd'hui, et la même période de l'année d'avant (null sans données l'année d'avant). */
  yearToDateEur: number;
  previousSamePeriodEur: number | null;
};

const cents = (v: string | null) => (v === null ? 0 : Number(v) / 100);

export async function companyRevenue(db: Queryable, contextId: string, today: string): Promise<CompanyRevenue> {
  const year = Number(today.slice(0, 4));
  const budgets = (
    await db.query<{ id: string }>(`SELECT id FROM connectors WHERE kind = 'actual-budget' AND context_id = $1 ORDER BY id`, [contextId])
  ).rows.map((r) => r.id);
  if (!budgets.length) return { budgets, year, quarters: quarterBars([]), yearToDateEur: 0, previousSamePeriodEur: null };
  const scope = `FROM finance_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN finance_accounts a ON a.connector_id = t.connector_id AND a.remote_id = t.account_remote_id
      LEFT JOIN finance_categories c ON c.connector_id = t.connector_id AND c.remote_id = t.category_remote_id
     WHERE i.archived_at IS NULL AND NOT t.transfer AND NOT t.starting_balance AND NOT a.off_budget
       AND t.amount_cents > 0 AND t.connector_id = ANY($1::text[])`;
  const sameDayLastYear = `${year - 1}${today.slice(4)}`;
  const [rows, totals] = await Promise.all([
    db.query<{ quarter: number; category: string | null; amount: string }>(
      `SELECT extract(quarter FROM t.booked_on)::int AS quarter, c.name AS category, sum(t.amount_cents)::text AS amount
         ${scope} AND extract(year FROM t.booked_on) = $2
        GROUP BY 1, 2`,
      [budgets, year],
    ),
    db.query<{ current: string | null; previous: string | null; previous_any: boolean }>(
      `SELECT sum(t.amount_cents) FILTER (WHERE t.booked_on BETWEEN make_date($2, 1, 1) AND $3::date)::text AS current,
              sum(t.amount_cents) FILTER (WHERE t.booked_on BETWEEN make_date($2 - 1, 1, 1) AND $4::date)::text AS previous,
              bool_or(extract(year FROM t.booked_on) = $2 - 1) AS previous_any
         ${scope}`,
      [budgets, year, today, sameDayLastYear],
    ),
  ]);
  const t = totals.rows[0]!;
  return {
    budgets,
    year,
    quarters: quarterBars(rows.rows.map((r) => ({ quarter: r.quarter, category: r.category, amountEur: cents(r.amount) }))),
    yearToDateEur: cents(t.current),
    previousSamePeriodEur: t.previous_any ? cents(t.previous) : null,
  };
}

/** Les demandes d'aide d'une application : ouvertes, et fermées depuis 90 jours (pour le délai de clôture). */
export async function supportRequests(db: Queryable, appIds: readonly string[], now: Date): Promise<SupportRequest[]> {
  if (!appIds.length) return [];
  const rows = await db.query<{
    item_id: string;
    title: string;
    status: SupportRequest["status"];
    priority: SupportRequest["priority"];
    origin: SupportRequest["origin"];
    received_at: Date;
    remote_updated_at: Date | null;
  }>(
    `SELECT r.item_id, i.title, r.status, r.priority, r.origin, r.received_at, r.remote_updated_at
       FROM hub_requests r JOIN items i ON i.id = r.item_id AND i.archived_at IS NULL
      WHERE r.app = ANY($1::text[]) AND (r.status <> 'closed' OR r.remote_updated_at >= $2::timestamptz - interval '90 days')
      ORDER BY r.received_at`,
    [appIds, now],
  );
  return rows.rows.map((r) => ({
    itemId: r.item_id,
    title: r.title,
    status: r.status,
    priority: r.priority,
    origin: r.origin,
    receivedAt: r.received_at,
    updatedAt: r.remote_updated_at,
  }));
}

export type RepoSummary = {
  repo: string;
  openPulls: { title: string; url: string; updatedAt: Date }[];
  /** Échecs des Actions des sept derniers jours. */
  failures: { title: string; url: string; at: Date }[];
  lastRelease: { title: string; url: string; at: Date } | null;
  lastCommit: { title: string; url: string; at: Date } | null;
};

/** Ce que le connecteur GitHub a lu du dépôt d'un projet. Null si le dépôt n'est pas suivi (rien lu). */
export async function repoSummary(db: Queryable, repo: string, now: Date): Promise<RepoSummary | null> {
  const rows = (
    await db.query<{ kind: string; title: string; url: string; state: string | null; occurred_at: Date }>(
      `SELECT DISTINCT ON (kind, remote_id) kind, title, url, state, occurred_at FROM github_activity
        WHERE repo = $1 ORDER BY kind, remote_id, occurred_at DESC`,
      [repo],
    )
  ).rows.sort((a, b) => b.occurred_at.getTime() - a.occurred_at.getTime());
  if (!rows.length) return null;
  const since = now.getTime() - 7 * 86_400_000;
  const first = (kind: string) => {
    const r = rows.find((x) => x.kind === kind);
    return r ? { title: r.title, url: r.url, at: r.occurred_at } : null;
  };
  return {
    repo,
    openPulls: rows
      .filter((r) => r.kind === "pull_request" && r.state === "open")
      .map((r) => ({ title: r.title, url: r.url, updatedAt: r.occurred_at })),
    failures: rows
      .filter((r) => r.kind === "workflow_failure" && r.occurred_at.getTime() >= since)
      .map((r) => ({ title: r.title, url: r.url, at: r.occurred_at })),
    lastRelease: first("release"),
    lastCommit: first("commit"),
  };
}
