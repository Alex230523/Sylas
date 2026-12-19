/**
 * Plan unique 31 : ce que la fenêtre d'un club (Tigerstorm) montre de sa vie sportive. Sans base de
 * données : la page et les tests l'importent.
 *
 * Deux calendriers, à ne pas confondre : les défraiements d'Alex suivent l'ANNÉE CIVILE (les plafonds
 * légaux sont annuels et remis à zéro le 1er janvier) ; le championnat, les matchs et la présence suivent
 * la SAISON SPORTIVE, qui commence en septembre et finit en août de l'année suivante.
 */

/** Premier mois de la saison sportive (septembre). */
export const SEASON_START_MONTH = 9;

/** La saison d'un jour : « 2026-27 » du 1er septembre 2026 au 31 août 2027. */
export function seasonOf(day: string): { label: string; start: string; end: string } {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const first = month >= SEASON_START_MONTH ? year : year - 1;
  return {
    label: `${first}-${String((first + 1) % 100).padStart(2, "0")}`,
    start: `${first}-${String(SEASON_START_MONTH).padStart(2, "0")}-01`,
    end: `${first + 1}-${String(SEASON_START_MONTH - 1).padStart(2, "0")}-31`,
  };
}

/**
 * Les indicateurs du club qu'une application peut envoyer au méga hub (contrat SYLAS, clés `club.*`) —
 * Parasport Manager d'abord. Sans eux, la case le dit : aucun chiffre n'est inventé.
 */
export const CLUB_TILES = [
  { key: "club.players", label: "Joueurs actifs" },
  { key: "club.coaches", label: "Coachs actifs" },
  { key: "club.matches", label: "Matchs joués" },
  { key: "club.attendance", label: "Présence aux entraînements" },
] as const;
export const CLUB_RANKING = { position: "club.ranking", teams: "club.ranking_teams" } as const;

type Metric = {
  key: string;
  label: string;
  value: number;
  unit: string | null;
  period: string | null;
  trend: "up" | "down" | "flat" | null;
};
type App = { label: string; contextId: string | null; enabled: boolean; metrics: readonly Metric[] };

export type ClubTile = { key: string; label: string; value: number | null; unit: string | null; period: string | null };
export type ClubFigures = {
  /** L'application qui envoie les chiffres du club, ou null s'il n'y en a pas. */
  source: string | null;
  tiles: ClubTile[];
  ranking: { position: number; teams: number | null } | null;
};

/**
 * Les chiffres du club : l'application rangée dans le projet d'abord, puis toute autre application
 * allumée qui envoie des indicateurs `club.*` (Parasport Manager, rangé sous sa propre casquette).
 */
export function clubFigures(apps: readonly App[], contextId: string): ClubFigures {
  const candidates = apps
    .filter((a) => a.enabled && a.metrics.some((m) => m.key.startsWith("club.")))
    .sort((a, b) => Number(b.contextId === contextId) - Number(a.contextId === contextId));
  const app = candidates[0];
  const find = (key: string) => app?.metrics.find((m) => m.key === key);
  const position = find(CLUB_RANKING.position);
  return {
    source: app?.label ?? null,
    tiles: CLUB_TILES.map((t) => {
      const m = find(t.key);
      // Le libellé de l'application passe devant le nôtre : c'est elle qui sait ce qu'elle compte.
      return { key: t.key, label: m?.label ?? t.label, value: m?.value ?? null, unit: m?.unit ?? null, period: m?.period ?? null };
    }),
    ranking: position ? { position: position.value, teams: find(CLUB_RANKING.teams)?.value ?? null } : null,
  };
}

/** « 3e sur 8 », « 1er sur 8 ». */
export function rankingLabel(r: { position: number; teams: number | null }): string {
  const place = r.position === 1 ? "1er" : `${r.position}e`;
  return r.teams ? `${place} sur ${r.teams}` : place;
}

/** Un rendez-vous du club est un match quand son titre le dit (« Match amical », « match à domicile »). */
export function isMatch(title: string): boolean {
  return /\bmatch(s)?\b/i.test(title);
}
