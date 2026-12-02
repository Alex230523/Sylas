import type { Pool } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { localDate, startOfLocalDay, startOfWeek } from "../../lib/time";
import { responseText } from "../../ai/claude";
import { callClaude, type AiDeps } from "../../ai/gateway";
import { HUB_WEEKLY_SYSTEM } from "../../ai/prompts/briefings";
import { untrusted } from "../../ai/untrusted";
import { getBriefing, saveBriefing, type Briefing } from "../assistant/briefings";
import { listHubApps, listHubEntries } from "./hub";

/**
 * Point hebdomadaire du méga hub (le lundi matin) : pour chaque application,
 * les tâches ouvertes par priorité, les demandes de la semaine, les
 * indicateurs ; plus l'activité GitHub. Claude Sonnet rédige, sans outil.
 */
export async function createHubWeekly(
  pool: Pool,
  deps: AiDeps,
  options: { now?: Date; actor: Actor; force?: boolean; signal?: AbortSignal },
): Promise<{ briefing: Briefing | null; created: boolean }> {
  const now = options.now ?? deps.now?.() ?? new Date();
  const today = localDate(now);
  const monday = startOfWeek(today);
  const existing = await getBriefing(pool, "hub_weekly", monday);
  if (existing && !options.force) return { briefing: existing, created: false };
  const [apps, entries, github] = await Promise.all([
    listHubApps(pool),
    listHubEntries(pool, { limit: 500 }, today),
    pool.query<{ repo: string; commits: number; open_prs: number; failures: number }>(
      `SELECT repo,
              count(*) FILTER (WHERE kind = 'commit' AND occurred_at >= $1)::int AS commits,
              count(*) FILTER (WHERE kind = 'pull_request' AND state = 'open')::int AS open_prs,
              count(*) FILTER (WHERE kind = 'workflow_failure' AND occurred_at >= $1)::int AS failures
         FROM github_activity GROUP BY repo ORDER BY repo`,
      [startOfLocalDay(monday)],
    ),
  ]);
  if (!apps.length && !github.rows.length) return { briefing: null, created: false };
  const perApp = apps.map((app) => {
    const mine = entries.filter((e) => e.connectorId === app.connectorId || e.app === app.appId);
    const tasks = mine.filter((e) => e.kind === "task");
    const requests = mine.filter((e) => e.kind === "request");
    const top = [...mine].sort((a, b) => b.urgency - a.urgency).slice(0, 5);
    return [
      `${app.label} (état de la synchronisation : ${app.status}) :`,
      `- tâches ouvertes : ${tasks.length} (urgentes ${tasks.filter((t) => t.priority === "urgent").length}, hautes ${tasks.filter((t) => t.priority === "high").length}, en retard ${tasks.filter((t) => t.dueOn && t.dueOn < today).length})`,
      `- demandes ouvertes : ${requests.length} (nouvelles ${requests.filter((r) => r.status === "new").length})`,
      `- indicateurs : ${app.metrics.map((m) => `${m.label} ${m.value}${m.unit ? ` ${m.unit}` : ""}${m.trend ? ` (${m.trend})` : ""}`).join(", ") || "aucun"}`,
      `- les plus urgentes :\n${untrusted("donnees_externes", top.map((e) => `  • ${e.kind === "task" ? "tâche" : "demande"} « ${e.title} » (${e.priority}${e.dueOn ? `, pour le ${e.dueOn}` : ""})`).join("\n") || "  (aucune)")}`,
    ].join("\n");
  });
  const githubText = github.rows.length
    ? github.rows
        .map(
          (r) =>
            `- ${r.repo} : ${r.commits} commit(s) cette semaine, ${r.open_prs} pull request(s) ouverte(s), ${r.failures} échec(s) de CI`,
        )
        .join("\n")
    : "(GitHub non branché)";
  const result = await callClaude(pool, deps, {
    purpose: "point-hebdo",
    system: HUB_WEEKLY_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Semaine du ${monday}.\n\n${perApp.join("\n\n") || "(aucune application branchée)"}\n\nGitHub :\n${githubText}`,
      },
    ],
    maxTokens: 1200,
    actor: options.actor,
    signal: options.signal,
  });
  const briefing = await saveBriefing(
    pool,
    {
      kind: "hub_weekly",
      periodStart: monday,
      periodEnd: today,
      content: responseText(result.response) || "Rien à signaler dans les applications cette semaine.",
      facts: { apps: apps.length, openEntries: entries.length },
      replace: options.force,
    },
    { actor: options.actor, notification: { title: "Le point hebdo du méga hub est prêt", href: "/hub#point-hebdo", push: false } },
  );
  return { briefing, created: true };
}
