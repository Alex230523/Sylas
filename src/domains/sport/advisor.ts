import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate, startOfWeek } from "../../lib/time";
import type { AdviceKind, AdviceSource } from "./advice-labels";
import { decidedKeys, forgetAdvice, recordAdvice } from "./advice-log";
import { applyAdvicePlan, readAdvice } from "./ai-advice";
import { dayLabel } from "./coach";
import { cancelPlannedSession, shiftPlannedSession, upcomingPlanned } from "./planning";
import type { ReadinessLevel } from "./readiness";
import { adviceText } from "./week-plan";
import { loadWeekPlan } from "./week-plan-store";

/**
 * Le conseiller unique de la semaine (31/12/2026, maquette validée par Alex). Avant, les règles de SYLAS
 * (Sport › Plan) et le conseil de l'IA (Aperçu) proposaient chacun leur semaine, sans se connaître. Ici les
 * deux se lisent ensemble : un texte d'ensemble (celui de l'IA, s'il y en a un), puis des propositions —
 * déplacer une séance (règle), en ajouter une (IA) — chacune avec « Accepter » et « Refuser ». Rien ne
 * bouge sans ce clic, et chaque décision va à l'historique.
 */
export type AdviceLine = {
  key: string;
  source: AdviceSource;
  kind: Extract<AdviceKind, "add" | "move" | "cancel">;
  title: string;
  why: string;
};

export type WeekAdvisor = {
  /** Le texte d'ensemble écrit par l'IA, s'il y a un conseil gardé. */
  overview: { headline: string; text: string; generatedAt: Date } | null;
  lines: AdviceLine[];
  /** Les constats sans geste possible (séance manquée sans jour libre…). */
  notes: { title: string; why: string }[];
  readiness: ReadinessLevel | null;
  hasSessions: boolean;
};

type Resolved = AdviceLine &
  ({ op: "shift"; workoutId: string; date: string } | { op: "plan"; planKey: string } | { op: "cancel"; workoutId: string });

async function resolve(
  db: Queryable,
  keyring: Keyring,
  today: string,
  now: Date,
): Promise<Omit<WeekAdvisor, "lines"> & { lines: Resolved[] }> {
  const [plan, stored] = await Promise.all([loadWeekPlan(db, startOfWeek(today), today, now), readAdvice(db, keyring)]);
  const lines: Resolved[] = [];
  const notes: WeekAdvisor["notes"] = [];
  for (const a of plan.advice) {
    const text = adviceText(a);
    if (a.entry && a.shiftTo) {
      lines.push({
        // Le jour actuel de la séance fait partie de la clé : refusée, la proposition ne revient pas ; déplacée, la séance peut en recevoir une autre.
        key: `rule:${a.kind}:${a.entry.id}:${a.entry.day}`,
        source: "rule",
        kind: "move",
        title: `« ${a.entry.name} » : ${dayLabel(a.entry.day)} → ${dayLabel(a.shiftTo)}`,
        why: [text.title, text.reason].filter(Boolean).join(" "),
        op: "shift",
        workoutId: a.entry.id,
        date: a.shiftTo,
      });
    } else notes.push({ title: text.title, why: text.reason });
  }
  // Une règle et l'IA peuvent viser le même jour : les deux se montrent, Alex choisit. Accepter les deux est
  // refusé au moment d'inscrire (« tu as déjà une séance prévue ce jour-là »), et rien n'est alors écrit.
  for (const l of stored?.plan ?? []) {
    if (l.appliedAt || !l.time || l.date <= today) continue;
    lines.push({
      key: `ai:add:${stored!.generatedAt.toISOString()}:${l.key}`,
      source: "ai",
      kind: "add",
      title: `« ${l.title} », ${dayLabel(l.date)} à ${l.time}`,
      why: l.why,
      op: "plan",
      planKey: l.key,
    });
  }
  // Étape 2 (31/12/2026) : l'IA propose aussi de déplacer ou d'annuler une séance déjà prévue. La proposition ne
  // vaut que si la séance est toujours prévue, au jour où l'IA l'a vue : déplacée ou faite entre-temps, elle tombe.
  const changes = stored?.changes ?? [];
  if (changes.length) {
    const upcoming = (await upcomingPlanned(db, today)).filter((p) => p.state === "upcoming");
    for (const c of changes) {
      const session = upcoming.find((p) => p.workoutId === c.workoutId);
      if (!session || localDate(session.start) !== c.from || c.from < today) continue;
      const key = `ai:${c.action}:${stored!.generatedAt.toISOString()}:${c.workoutId}`;
      if (c.action === "move" && c.to && c.to >= today)
        lines.push({
          key,
          source: "ai",
          kind: "move",
          title: `« ${session.name} » : ${dayLabel(c.from)} → ${dayLabel(c.to)}`,
          why: c.why,
          op: "shift",
          workoutId: c.workoutId,
          date: c.to,
        });
      else if (c.action === "cancel")
        lines.push({
          key,
          source: "ai",
          kind: "cancel",
          title: `« ${session.name} », ${dayLabel(c.from)}`,
          why: c.why,
          op: "cancel",
          workoutId: c.workoutId,
        });
    }
  }
  const decided = await decidedKeys(
    db,
    lines.map((l) => l.key),
  );
  const overview = stored?.advice.overview.text
    ? { headline: stored.advice.overview.headline, text: stored.advice.overview.text, generatedAt: stored.generatedAt }
    : null;
  return {
    overview,
    lines: lines.filter((l) => !decided.has(l.key)),
    notes,
    readiness: plan.readiness,
    hasSessions: plan.week.stats.total > 0 || plan.advice.length > 0,
  };
}

/** Ce que le conseiller propose aujourd'hui, sans ce qu'Alex a déjà accepté ou refusé. */
export async function weekAdvisor(db: Queryable, keyring: Keyring, today = localDate(), now = new Date()): Promise<WeekAdvisor> {
  const { lines, ...rest } = await resolve(db, keyring, today, now);
  return { ...rest, lines: lines.map(({ key, source, kind, title, why }) => ({ key, source, kind, title, why })) };
}

export const decideAdviceSchema = z.strictObject({
  keys: z.array(z.string().min(1).max(200)).min(1).max(10),
  decision: z.enum(["accepted", "refused"]),
});

/**
 * Accepter ou refuser des propositions. Le navigateur n'envoie que des clés : la séance, le jour et l'heure
 * sont relus ici, dans l'état du moment. Tout ou rien : une proposition qui n'existe plus, ou qui ne peut plus
 * s'appliquer (jour pris entre-temps), refuse l'ensemble et rien n'est écrit.
 */
export async function decideWeekAdvice(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof decideAdviceSchema>,
  actor: Actor,
  now = new Date(),
): Promise<{ decided: number }> {
  const { keys, decision } = decideAdviceSchema.parse(input);
  const wanted = [...new Set(keys)];
  return withTransaction(db, async (client) => {
    const current = await resolve(client, keyring, localDate(now), now);
    const chosen = wanted.map((key) => current.lines.find((l) => l.key === key));
    if (chosen.some((l) => !l)) throw new AppError("NOT_FOUND", "cette proposition n'existe plus : la page va se mettre à jour");
    const lines = chosen as Resolved[];
    if (decision === "accepted") {
      for (const l of lines) {
        if (l.op === "shift") await shiftPlannedSession(client, l.workoutId, { date: l.date }, actor, now);
        // Cette séance-là seulement : le reste de sa série, s'il y en a une, ne bouge pas.
        if (l.op === "cancel") await cancelPlannedSession(client, l.workoutId, { scope: "one" }, actor);
      }
      const planKeys = lines.flatMap((l) => (l.op === "plan" ? [l.planKey] : []));
      if (planKeys.length) await applyAdvicePlan(client, keyring, { keys: planKeys }, actor, now);
    }
    for (const l of lines) {
      await recordAdvice(
        client,
        keyring,
        { source: l.source, scope: "week", kind: l.kind, dedupeKey: l.key, body: { title: l.title, why: l.why }, decision },
        now,
      );
      // L'événement dit qu'une décision a été prise et sur quel genre de conseil : jamais la séance ni son nom.
      await emitEvent(client, { type: "sport.advice_decided", actor, payload: { source: l.source, kind: l.kind, decision } });
    }
    return { decided: lines.length };
  });
}

/** Effacer un conseil de l'historique, ou tout. Noté à l'audit, sans contenu. */
export async function forgetAdviceHistory(db: Queryable, id: string | "all", actor: Actor): Promise<{ removed: number }> {
  return withTransaction(db, async (client) => {
    const removed = await forgetAdvice(client, id);
    if (removed) await audit(client, { actor, action: "sport.advice_history_cleared", details: { all: id === "all", removed } });
    return { removed };
  });
}
