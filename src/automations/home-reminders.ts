import type { Pool } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { notify } from "../lib/notifications/notifications";
import { localTime } from "../lib/time";
import { createProposal } from "../domains/assistant/proposals";
import { activeAwayPlans, markReplySet, markSceneApplied, planSteps, tripsNeedingAwayProposal } from "../domains/home/away";
import { getEntity, getHomeSettings, markMovieScene, movieSceneMarks } from "../domains/home/entities";
import { awayMessage, isEvening } from "../domains/home/format";
import { applyScene, homeAssistantReady } from "../connectors/home-accounts";
import type { HomeAssistantFactory } from "../connectors/home-assistant";
import { setAutoReply, type AutoReplyDeps } from "../connectors/mail-auto-reply";

/**
 * Automatisations du lot 9 « Maison connectée et Streameo » (catalogue :
 * catalog.ts ; câblage : builtin.ts ; ADR 0035). Rien ne part chez Claude.
 *
 * - « Soirée Streameo » : un film ou un épisode lancé EN DIRECT le soir (17 h
 *   à 5 h) pose la scène choisie (lumières tamisées) ; la fin du film pose la
 *   scène de fin, si Alex en a choisi une. Pas deux fois pour le même film ;
 * - « Mode absence » : un voyage qui part dans les 3 jours donne une
 *   PROPOSITION ; une fois validée, la règle pose les réponses automatiques
 *   (programmées sur les dates du voyage), la scène d'absence le premier jour
 *   et celle du retour le dernier.
 */
export type HomeDeps = {
  create?: HomeAssistantFactory;
  mail?: AutoReplyDeps;
  /** Le soir ? (les tests fixent la réponse : l'heure réelle d'un passage de CI n'est pas choisie). */
  evening?: (localTime: string) => boolean;
};

const MOVIE_WINDOW_MS = 10 * 60_000;
const RESTART_GAP_MS = 3 * 3_600_000;
const END_AFTER_START_MS = 6 * 3_600_000;

type PlaybackRow = { occurred_at: Date; kind: string };

async function latestPlayback(
  pool: Pool,
  type: "media.playback_started" | "media.playback_finished",
  now: Date,
): Promise<PlaybackRow | null> {
  const live = type === "media.playback_started" ? `AND (payload->>'live')::boolean` : "";
  return (
    (
      await pool.query<PlaybackRow>(
        `SELECT occurred_at, payload->>'kind' AS kind FROM events
          WHERE type = $1 AND payload->>'kind' IN ('movie', 'episode') AND occurred_at > $2 ${live}
          ORDER BY occurred_at DESC LIMIT 1`,
        [type, new Date(now.getTime() - MOVIE_WINDOW_MS)],
      )
    ).rows[0] ?? null
  );
}

export async function movieEvening(
  pool: Pool,
  keyring: Keyring,
  actor: Actor,
  now: Date,
  dryRun: boolean,
  deps: HomeDeps = {},
): Promise<{ applied: ("start" | "end")[]; skipped: string | null }> {
  const settings = await getHomeSettings(pool);
  if (!settings.movieScene && !settings.movieEndScene) return { applied: [], skipped: "aucune scène choisie (Réglages › Maison)" };
  if (!(await homeAssistantReady(pool))) return { applied: [], skipped: "Home Assistant n'est pas branché" };
  const marks = await movieSceneMarks(pool);
  const applied: ("start" | "end")[] = [];

  const started = await latestPlayback(pool, "media.playback_started", now);
  const startAllowed =
    !marks.start || now.getTime() - marks.start.getTime() > RESTART_GAP_MS || (marks.end !== null && marks.end > marks.start);
  if (
    settings.movieScene &&
    started &&
    (deps.evening ?? isEvening)(localTime(started.occurred_at)) &&
    startAllowed &&
    (!marks.start || started.occurred_at > marks.start)
  ) {
    if (!dryRun) {
      await applyScene(pool, keyring, settings.movieScene, actor, deps.create);
      await markMovieScene(pool, "start", now);
    }
    applied.push("start");
    return { applied, skipped: null };
  }

  const finished = await latestPlayback(pool, "media.playback_finished", now);
  const afterOurStart =
    marks.start !== null && now.getTime() - marks.start.getTime() < END_AFTER_START_MS && (!marks.end || marks.end < marks.start);
  if (settings.movieEndScene && finished && afterOurStart && finished.occurred_at > marks.start!) {
    if (!dryRun) {
      await applyScene(pool, keyring, settings.movieEndScene, actor, deps.create);
      await markMovieScene(pool, "end", now);
    }
    applied.push("end");
  }
  return { applied, skipped: null };
}

export type AwayRun = { proposed: string[]; replies: number; scenes: number; failures: string[] };

export async function awayMode(
  pool: Pool,
  keyring: Keyring,
  actor: Actor,
  today: string,
  dryRun: boolean,
  deps: HomeDeps = {},
): Promise<AwayRun> {
  const run: AwayRun = { proposed: [], replies: 0, scenes: 0, failures: [] };
  const settings = await getHomeSettings(pool);
  const homeReady = await homeAssistantReady(pool);
  // Une scène réglée qui n'existe plus dans Home Assistant n'est pas proposée.
  const usable = async (scene: string | null) => (homeReady && scene && (await getEntity(pool, scene)) ? scene : null);
  const awayScene = await usable(settings.awayScene);
  const backScene = await usable(settings.backScene);

  // 1. Proposer, pour chaque voyage qui part bientôt.
  if (awayScene || backScene || settings.awayMailboxes.length) {
    for (const trip of await tripsNeedingAwayProposal(pool, today)) {
      run.proposed.push(trip.title);
      if (dryRun) continue;
      await createProposal(
        pool,
        {
          kind: "set_away_mode",
          source: "automation",
          payload: {
            tripId: trip.id,
            startsOn: trip.startsOn,
            endsOn: trip.endsOn,
            awayScene,
            backScene,
            mailboxes: settings.awayMailboxes,
            message: settings.awayMailboxes.length ? awayMessage(settings.awayMessage, trip.endsOn) : null,
          },
        },
        actor,
        { notify: true },
      );
    }
  }

  // 2. Exécuter les plans validés, étape par étape.
  for (const plan of await activeAwayPlans(pool, today)) {
    const steps = planSteps(plan, today);
    for (const mailbox of steps.replies) {
      if (dryRun) {
        run.replies++;
        continue;
      }
      try {
        await setAutoReply(
          pool,
          keyring,
          mailbox,
          { startsOn: plan.startsOn, endsOn: plan.endsOn, message: plan.message ?? "" },
          deps.mail,
        );
        await markReplySet(pool, plan.tripId, mailbox, actor);
        run.replies++;
      } catch (error) {
        run.failures.push((error as Error).message);
        await notify(pool, {
          level: "warning",
          title: "Réponse automatique non posée",
          body: (error as Error).message.slice(0, 300),
          href: "/maison#absence",
          source: actor,
          itemId: plan.tripId,
          dedupeKey: `absence-reponse-${plan.tripId}-${mailbox}-${today}`,
        });
      }
    }
    for (const step of ["away", "back"] as const) {
      const scene = step === "away" ? plan.awayScene : plan.backScene;
      if (!(step === "away" ? steps.away : steps.back) || !scene) continue;
      if (dryRun) {
        run.scenes++;
        continue;
      }
      try {
        await applyScene(pool, keyring, scene, actor, deps.create);
        await markSceneApplied(pool, plan.tripId, step, actor);
        run.scenes++;
      } catch (error) {
        run.failures.push((error as Error).message);
        await notify(pool, {
          level: "warning",
          title: step === "away" ? "Mode absence non posé" : "Scène du retour non posée",
          body: (error as Error).message.slice(0, 300),
          href: "/maison#absence",
          source: actor,
          itemId: plan.tripId,
          dedupeKey: `absence-scene-${plan.tripId}-${step}-${today}`,
        });
      }
    }
  }
  return run;
}
