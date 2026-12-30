import { describe, expect, it } from "vitest";
import { estimateVisit, spokenMinutes } from "@/domains/sport/checkins";

/** Passages à la salle (30/12/2026) : la durée estimée d'une visite. */
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 29, 17, 12 + minutes));

describe("durée estimée d'une visite à la salle", () => {
  it("un seul passage ne dit rien du départ", () => {
    expect(estimateVisit([])).toBeNull();
    expect(estimateVisit([at(0)])).toBeNull();
  });

  it("deux passages : le temps entre eux, plus un demi-intervalle, à ce demi-intervalle près", () => {
    // 60 minutes entre les deux : on reste en moyenne 30 minutes de plus.
    expect(estimateVisit([at(0), at(60)])).toEqual({ checkins: 2, minutes: 90, marginMinutes: 30 });
  });

  it("plus il y a de passages, plus la marge se resserre", () => {
    // 40, 20, 30 minutes : 90 minutes en tout, 30 de moyenne, donc 15 de plus.
    expect(estimateVisit([at(0), at(40), at(60), at(90)])).toEqual({ checkins: 4, minutes: 105, marginMinutes: 15 });
  });

  it("l'ordre de réception ne compte pas", () => {
    expect(estimateVisit([at(90), at(0), at(60), at(40)])).toEqual(estimateVisit([at(0), at(40), at(60), at(90)]));
  });

  it("deux passages à moins de 5 minutes : pas une durée", () => {
    expect(estimateVisit([at(0), at(3)])).toBeNull();
  });

  it("arrondit à 5 minutes et ne dépasse pas 10 heures", () => {
    expect(estimateVisit([at(0), at(47)])).toEqual({ checkins: 2, minutes: 70, marginMinutes: 25 });
    expect(estimateVisit([at(0), at(900)])!.minutes).toBe(600);
  });

  it("dit une durée comme on la dit", () => {
    expect(spokenMinutes(45)).toBe("45 min");
    expect(spokenMinutes(60)).toBe("1 h");
    expect(spokenMinutes(95)).toBe("1 h 35");
    expect(spokenMinutes(125)).toBe("2 h 05");
  });
});
