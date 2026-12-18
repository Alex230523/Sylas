import { createHash } from "node:crypto";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { parseCsv } from "../sport/strava-archive";

/**
 * Historique Netflix (lot 20, exports RGPD) : Alex demande une copie de ses
 * données à Netflix (netflix.com › Compte › Télécharger vos informations
 * personnelles) et dépose `CONTENT_INTERACTION/ViewingActivity.csv` dans
 * Réglages › Imports. Les films et épisodes VUS rejoignent l'historique de
 * Streameo (profil « Netflix · … »), donc le Hall of Fame et le récap de
 * l'année. Rien n'est envoyé à une IA ; le fichier n'est pas gardé.
 *
 * Netflix note des SÉANCES (une par visionnage, souvent plusieurs par film),
 * sans la durée du titre : un film compte comme vu à partir de 45 minutes
 * regardées au total, un épisode à partir de 15. Bandes-annonces, aperçus et
 * résumés (colonne « Supplemental Video Type ») sont ignorés. Un titre déjà
 * importé ne l'est pas deux fois.
 */
export const NETFLIX_MOVIE_MINUTES = 45;
export const NETFLIX_EPISODE_MINUTES = 15;

export type NetflixTitle = {
  profile: string;
  title: string;
  kind: "movie" | "episode";
  seriesTitle: string | null;
  season: number | null;
  episodeTitle: string | null;
  watchedSeconds: number;
  firstStart: Date;
  lastEnd: Date;
};

const SEASON =
  /^(saison|season|staffel|temporada|stagione|seizoen|partie|part|volume|vol\.|livre|book|chapitre|chapter|série limitée|mini-série|limited series|miniseries)\b/i;

/** « Stranger Things : Saison 1 : Chapitre un » → série, saison 1, épisode. Un titre sans saison est un film. */
export function splitNetflixTitle(title: string): Pick<NetflixTitle, "kind" | "seriesTitle" | "season" | "episodeTitle"> {
  const parts = title
    .split(/\s*:\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 3 && SEASON.test(parts[1]!)) {
    const season = /(\d{1,3})/.exec(parts[1]!)?.[1];
    return { kind: "episode", seriesTitle: parts[0]!, season: season ? Number(season) : null, episodeTitle: parts.slice(2).join(" : ") };
  }
  if (parts.length >= 2 && /^(épisode|episode|ep\.)\s*\d+/i.test(parts[parts.length - 1]!)) {
    return { kind: "episode", seriesTitle: parts[0]!, season: null, episodeTitle: parts.slice(1).join(" : ") };
  }
  return { kind: "movie", seriesTitle: null, season: null, episodeTitle: null };
}

/** « 01:42:05 » → 6125 secondes. */
function seconds(duration: string): number {
  const m = /^(\d{1,3}):(\d{2}):(\d{2})$/.exec(duration.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

/** L'heure de Netflix est en UTC, sans fuseau : « 2026-11-02 20:14:07 ». */
function utc(value: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(value.trim());
  if (!m) return null;
  const date = new Date(`${m[1]}T${m[2]}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export type NetflixParse = { titles: NetflixTitle[]; sessions: number; ignored: number };

/** Lit ViewingActivity.csv : regroupe les séances par profil et par titre. Pur. */
export function parseNetflixViewing(csv: string): NetflixParse {
  const rows = parseCsv(csv.replace(/^\uFEFF/, ""));
  const header = (rows[0] ?? []).map((c) => c.trim());
  const col = (name: string) => header.indexOf(name);
  const [profileCol, startCol, durationCol, titleCol, supplementalCol] = [
    col("Profile Name"),
    col("Start Time"),
    col("Duration"),
    col("Title"),
    col("Supplemental Video Type"),
  ];
  if ([profileCol, startCol, durationCol, titleCol].some((i) => i < 0)) {
    throw new AppError("INVALID_INPUT", "ce n'est pas ViewingActivity.csv de Netflix (colonnes Profile Name, Start Time, Duration, Title)");
  }
  const byKey = new Map<string, NetflixTitle>();
  let sessions = 0;
  let ignored = 0;
  for (const row of rows.slice(1)) {
    if (row.every((c) => !c.trim())) continue;
    sessions++;
    const start = utc(row[startCol] ?? "");
    const title = (row[titleCol] ?? "").trim().slice(0, 300);
    const profile = (row[profileCol] ?? "").trim().slice(0, 60) || "Netflix";
    const watched = seconds(row[durationCol] ?? "");
    if (!start || !title || watched <= 0 || (supplementalCol >= 0 && (row[supplementalCol] ?? "").trim())) {
      ignored++;
      continue;
    }
    const key = `${profile}\u0000${title}`;
    const end = new Date(start.getTime() + watched * 1000);
    const known = byKey.get(key);
    if (known) {
      known.watchedSeconds += watched;
      if (start < known.firstStart) known.firstStart = start;
      if (end > known.lastEnd) known.lastEnd = end;
    } else {
      byKey.set(key, { profile, title, ...splitNetflixTitle(title), watchedSeconds: watched, firstStart: start, lastEnd: end });
    }
  }
  return { titles: [...byKey.values()], sessions, ignored };
}

export function isWatched(t: Pick<NetflixTitle, "kind" | "watchedSeconds">): boolean {
  return t.watchedSeconds >= (t.kind === "movie" ? NETFLIX_MOVIE_MINUTES : NETFLIX_EPISODE_MINUTES) * 60;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "profil";

export type NetflixImportReport = {
  sessions: number;
  films: number;
  episodes: number;
  alreadyKnown: number;
  notFinished: number;
  ignored: number;
};

/**
 * Range dans l'historique de Streameo ce que Netflix dit avoir été vu : une
 * fiche « finie » par titre et par profil, avec la date de la dernière séance.
 * Jamais de reprise en cours (la reprise reste celle de Streameo).
 */
export async function importNetflixHistory(db: Queryable, csv: string, actor: Actor): Promise<NetflixImportReport> {
  const parsed = parseNetflixViewing(csv);
  return withTransaction(db, async (client) => {
    const report: NetflixImportReport = {
      sessions: parsed.sessions,
      films: 0,
      episodes: 0,
      alreadyKnown: 0,
      notFinished: 0,
      ignored: parsed.ignored,
    };
    const profiles = new Set<string>();
    for (const t of parsed.titles) {
      if (!isWatched(t)) {
        report.notFinished++;
        continue;
      }
      const profileId = `netflix-${slug(t.profile)}`;
      if (!profiles.has(profileId)) {
        await client.query(
          `INSERT INTO media_profiles (id, name, seen_at) VALUES ($1, $2, now()) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
          [profileId, `Netflix · ${t.profile}`],
        );
        profiles.add(profileId);
      }
      const mediaId = `netflix:${createHash("sha256").update(t.title).digest("hex").slice(0, 24)}`;
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO media_watch (profile_id, media_id, kind, title, series_title, season, duration_seconds, position_seconds,
                                  status, first_started_at, last_event_at, finished_at, finish_count)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'finished', $8, $9, $9, 1)
         ON CONFLICT (profile_id, media_id) DO NOTHING RETURNING id`,
        [
          profileId,
          mediaId,
          t.kind,
          (t.kind === "episode" ? (t.episodeTitle ?? t.title) : t.title).slice(0, 300),
          t.seriesTitle?.slice(0, 300) ?? null,
          t.season !== null && t.season <= 1000 ? t.season : null,
          Math.min(t.watchedSeconds, 172_800),
          t.firstStart,
          t.lastEnd,
        ],
      );
      const watchId = inserted.rows[0]?.id;
      if (!watchId) {
        report.alreadyKnown++;
        continue;
      }
      await client.query(`INSERT INTO media_finishes (watch_id, finished_at) VALUES ($1, $2)`, [watchId, t.lastEnd]);
      if (t.kind === "movie") report.films++;
      else report.episodes++;
    }
    // Un seul événement pour tout l'import (pas un par titre) : des comptes, jamais un titre.
    await emitEvent(client, {
      type: "media.history_imported",
      actor,
      payload: { source: "netflix", films: report.films, episodes: report.episodes },
    });
    return report;
  });
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Le compte rendu de l'import, en une phrase. */
export function netflixReportText(r: NetflixImportReport): string {
  const parts = [`${plural(r.films, "film", "films")} et ${plural(r.episodes, "épisode", "épisodes")} ajoutés à ton historique`];
  if (r.alreadyKnown) parts.push(`${plural(r.alreadyKnown, "titre déjà importé", "titres déjà importés")}`);
  if (r.notFinished)
    parts.push(
      `${plural(r.notFinished, "titre à peine commencé", "titres à peine commencés")} (pas compté${r.notFinished > 1 ? "s" : ""})`,
    );
  return `${parts.join(", ")}.`;
}
