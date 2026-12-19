import { describe, expect, it } from "vitest";
import { bandDate, bandLabel, hallBand, type BandEntry } from "@/lib/hall-band";

const entry = (id: string, day: string, extra: Partial<BandEntry> = {}): BandEntry => ({
  id,
  day,
  kind: "trophy",
  title: id,
  detail: null,
  href: `/hall-of-fame#trophee-${id}`,
  photo: null,
  ...extra,
});

describe("bandeau Hall of Fame (plan unique 17)", () => {
  const today = "2026-12-18";

  it("met le souvenir d'il y a un an en premier, puis les plus récents", () => {
    const cards = hallBand(
      [entry("ancien", "2026-03-02"), entry("recent", "2026-12-12"), entry("un-an", "2025-12-18"), entry("futur", "2026-12-25")],
      today,
    );
    expect(cards.map((c) => c.id)).toEqual(["un-an", "recent", "ancien"]);
    expect(cards[0]!.anniversary).toBe("exact");
    expect(cards[1]!.anniversary).toBeNull();
  });

  it("à trois jours près, le plus proche du jour exact, avec photo à égalité", () => {
    const cards = hallBand(
      [
        entry("loin", "2025-12-15"),
        entry("sans", "2025-12-19"),
        entry("avec", "2025-12-17", { photo: "photo" }),
        entry("trop", "2025-12-10"),
      ],
      today,
    );
    expect(cards[0]).toMatchObject({ id: "avec", anniversary: "near" });
    // Les autres souvenirs de l'an dernier restent des cartes ordinaires.
    expect(cards.slice(1).every((c) => c.anniversary === null)).toBe(true);
  });

  it("sans souvenir d'il y a un an, rien n'est souligné ; huit cartes au plus", () => {
    const cards = hallBand(
      Array.from({ length: 12 }, (_, i) => entry(`t${i}`, `2026-11-${String(i + 1).padStart(2, "0")}`)),
      today,
    );
    expect(cards).toHaveLength(8);
    expect(cards[0]!.id).toBe("t11");
    expect(cards.some((c) => c.anniversary)).toBe(false);
    expect(hallBand([], today)).toEqual([]);
  });

  it("le 29 février retombe sur le 28 l'année d'avant", () => {
    expect(hallBand([entry("a", "2027-02-28")], "2028-02-29")[0]!.anniversary).toBe("exact");
  });

  it("écrit l'étiquette dorée comme la maquette", () => {
    const [memory, trophy] = hallBand([entry("un-an", "2025-12-18"), entry("semi", "2026-12-12")], today);
    expect(bandLabel(memory!, today)).toBe("Il y a un an aujourd'hui");
    expect(bandLabel(trophy!, today)).toBe("Trophée · 12 déc.");
    expect(bandLabel({ ...trophy!, kind: "trip", day: "2026-09-04" }, today)).toBe("Voyage · septembre");
    expect(bandDate("2025-06-14", today)).toBe("juin 2025");
    expect(bandLabel({ ...memory!, anniversary: "near", day: "2025-12-16" }, today)).toBe("Il y a un an · 16 déc.");
  });
});
