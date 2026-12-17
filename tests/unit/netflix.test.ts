import { describe, expect, it } from "vitest";
import { isWatched, netflixReportText, parseNetflixViewing, splitNetflixTitle } from "@/domains/streameo/netflix";

const CSV = [
  "Profile Name,Start Time,Duration,Attributes,Title,Supplemental Video Type,Device Type,Bookmark,Latest Bookmark,Country",
  "Alex,2026-11-02 20:14:07,00:52:10,,Film d'essai,,Apple TV,00:52:10,00:52:10,BE (Belgium)",
  "Alex,2026-11-03 19:00:00,00:40:00,,Film d'essai,,Apple TV,01:32:10,01:32:10,BE (Belgium)",
  "Alex,2026-11-04 21:00:00,00:01:30,,Série Témoin : Saison 1 : Le début,TRAILER,iPhone,00:01:30,00:01:30,BE (Belgium)",
  "Alex,2026-11-04 21:05:00,00:44:00,,Série Témoin : Saison 1 : Le début,,iPhone,00:44:00,00:44:00,BE (Belgium)",
  "Invité,2026-11-05 18:00:00,00:05:00,,Autre film,,TV,00:05:00,00:05:00,BE (Belgium)",
].join("\n");

describe("Netflix (lot 20)", () => {
  it("reconnaît un épisode à sa saison, et un film sinon", () => {
    expect(splitNetflixTitle("Stranger Things : Saison 4 : Chapitre un : Le club Hellfire")).toEqual({
      kind: "episode",
      seriesTitle: "Stranger Things",
      season: 4,
      episodeTitle: "Chapitre un : Le club Hellfire",
    });
    expect(splitNetflixTitle("The Crown: Season 2: Misadventure").season).toBe(2);
    expect(splitNetflixTitle("Mission : Impossible").kind).toBe("movie");
    expect(splitNetflixTitle("Inception").kind).toBe("movie");
  });

  it("additionne les séances d'un titre et ignore bandes-annonces et aperçus", () => {
    const { titles, sessions, ignored } = parseNetflixViewing(`\uFEFF${CSV}`);
    expect({ sessions, ignored }).toEqual({ sessions: 5, ignored: 1 });
    const film = titles.find((t) => t.title === "Film d'essai")!;
    expect(film).toMatchObject({ kind: "movie", watchedSeconds: 92 * 60 + 10 });
    expect(film.lastEnd.toISOString()).toBe("2026-11-03T19:40:00.000Z");
    expect(isWatched(film)).toBe(true);
    expect(isWatched(titles.find((t) => t.title === "Autre film")!)).toBe(false);
    expect(() => parseNetflixViewing("a,b\n1,2")).toThrow(/ViewingActivity/);
  });

  it("résume l'import en une phrase", () => {
    expect(netflixReportText({ sessions: 9, films: 1, episodes: 2, alreadyKnown: 0, notFinished: 1, ignored: 1 })).toBe(
      "1 film et 2 épisodes ajoutés à ton historique, 1 titre à peine commencé (pas compté).",
    );
  });
});
