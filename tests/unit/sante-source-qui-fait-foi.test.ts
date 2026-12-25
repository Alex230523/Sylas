import { describe, expect, it } from "vitest";
import { isAuthoritative, NO_AUTHORITY, preferAuthority, type Authority } from "@/domains/health/authority";

/** ADR 0065 : la source qui fait foi pour la valeur d'un jour. Provenances fictives. */
describe("source qui fait foi", () => {
  const obs = (kind: "weight" | "body_fat_pct", day: string, source: string, origin: string | null, segment = "") => ({
    kind,
    day,
    segment,
    source,
    origin,
  });
  const authority: Authority = new Map([["weight", "Balance A"]]);

  it("sans désignation, garde tout, dans l'ordre", () => {
    const list = [obs("weight", "2026-12-01", "apple_health", "Balance A"), obs("weight", "2026-12-01", "file", "Balance B")];
    expect(preferAuthority(list, NO_AUTHORITY)).toEqual(list);
  });

  it("le jour où la source désignée a mesuré, elle compte seule pour cette sorte", () => {
    const list = [
      obs("weight", "2026-12-01", "apple_health", "Balance B"),
      obs("weight", "2026-12-01", "apple_health", "Balance A"),
      obs("weight", "2026-12-01", "manual", null),
      obs("body_fat_pct", "2026-12-01", "apple_health", "Balance B"),
      obs("weight", "2026-12-02", "apple_health", "Balance B"),
    ];
    expect(preferAuthority(list, authority)).toEqual([list[1], list[3], list[4]]);
  });

  it("vaut par membre : le tronc de la source désignée n'écarte pas le corps entier d'une autre", () => {
    const list = [obs("weight", "2026-12-01", "file", "Balance A", "trunk"), obs("weight", "2026-12-01", "apple_health", "Balance B")];
    expect(preferAuthority(list, authority)).toEqual(list);
  });

  it("le même nom reçu par un fichier fait foi aussi ; une saisie à la main, jamais", () => {
    expect(isAuthoritative(obs("weight", "2026-12-01", "file", "Balance A"), authority)).toBe(true);
    expect(isAuthoritative(obs("weight", "2026-12-01", "manual", "Balance A"), authority)).toBe(false);
    expect(isAuthoritative(obs("body_fat_pct", "2026-12-01", "apple_health", "Balance A"), authority)).toBe(false);
    expect(isAuthoritative(obs("weight", "2026-12-01", "apple_health", null), authority)).toBe(false);
  });
});
