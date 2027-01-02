import { describe, expect, it } from "vitest";
import {
  checkMigrationNames,
  SAME_MINUTE_PAIR,
  SAME_MINUTE_PAIRS,
  compareMigrationNames,
  compareWithBase,
  utcStamp,
} from "@/lib/db/migrations";

/** Noms des migrations (ADR 0054) : numéros historiques, puis heure UTC de création ; jamais de doublon. */
describe("noms des migrations", () => {
  it("applique les numéros historiques avant les horodatés", () => {
    const names = ["202612191630_b.sql", "0066_a.sql", "0001_foundation.sql", "202612191629_c.sql"];
    expect([...names].sort(compareMigrationNames)).toEqual([
      "0001_foundation.sql",
      "0066_a.sql",
      "202612191629_c.sql",
      "202612191630_b.sql",
    ]);
  });

  it("garde les trois migrations Messages de la production à côté des numéros officiels", () => {
    const sorted = checkMigrationNames([
      "0059_remarques_ecartees.sql",
      "0059_liens_messages.sql",
      "0060_vo2_max.sql",
      "0060_messages_partages.sql",
      "0061_chevauchements_acceptes.sql",
      "0061_passerelle_messages.sql",
    ]);
    // Les trois Messages restent dans leur ordre entre elles.
    expect(sorted.filter((n) => /messages/.test(n))).toEqual([
      "0059_liens_messages.sql",
      "0060_messages_partages.sql",
      "0061_passerelle_messages.sql",
    ]);
  });

  it("refuse tout autre doublon, historique ou horodaté, et un nom mal formé", () => {
    expect(() => checkMigrationNames(["0062_a.sql", "0062_b.sql"])).toThrow(/Numéro de migration en double : 0062/);
    expect(() => checkMigrationNames(["202612191630_a.sql", "202612191630_b.sql"])).toThrow(/en double : 202612191630/);
    // La paire du 25/12 passe, dans un seul ordre ; jamais un troisième fichier de la même minute, ni l'un d'eux avec un autre.
    expect(checkMigrationNames([...SAME_MINUTE_PAIR].reverse())).toEqual([...SAME_MINUTE_PAIR]);
    for (const other of ["202612250949_autre.sql", "202612250949_zebre.sql"]) {
      expect(() => checkMigrationNames([...SAME_MINUTE_PAIR, other])).toThrow(/en double : 202612250949/);
      for (const one of SAME_MINUTE_PAIR) expect(() => checkMigrationNames([one, other])).toThrow(/en double : 202612250949/);
    }
    // La paire du 02/01/2027 (#414, #416) : même règle, seule la paire exacte passe.
    expect(SAME_MINUTE_PAIRS).toHaveLength(2);
    for (const pair of SAME_MINUTE_PAIRS) {
      const stamp = pair[0].slice(0, 12);
      expect(pair[1].slice(0, 12)).toBe(stamp);
      expect(checkMigrationNames([...pair].reverse())).toEqual([...pair]);
      expect(() => checkMigrationNames([...pair, `${stamp}_autre.sql`])).toThrow(new RegExp(`en double : ${stamp}`));
      for (const one of pair) expect(() => checkMigrationNames([one, `${stamp}_zebre.sql`])).toThrow(new RegExp(`en double : ${stamp}`));
    }
    expect(() => checkMigrationNames(["67_a.sql"])).toThrow(/Nom de migration invalide/);
    expect(() => checkMigrationNames(["202612191630_Majuscule.sql"])).toThrow(/Nom de migration invalide/);
  });

  it("donne l'heure UTC à la minute", () => {
    expect(utcStamp(new Date("2026-12-19T15:30:59.999Z"))).toBe("202612191530");
  });
});

describe("une branche face à main", () => {
  const main = new Map([
    ["0001_foundation.sql", "A"],
    ["0066_seances.sql", "B"],
    ["202612191000_x.sql", "C"],
  ]);
  const now = new Date("2026-12-19T16:00:00Z");

  it("accepte une nouvelle migration horodatée plus récente que main", () => {
    expect(compareWithBase(main, new Map([...main, ["202612191530_y.sql", "D"]]), now)).toEqual([]);
  });

  it("refuse une migration de main modifiée, renommée ou supprimée", () => {
    const changed = new Map(main);
    changed.set("0001_foundation.sql", "A modifiée");
    expect(compareWithBase(main, changed, now).join()).toMatch(/modifiée : 0001_foundation.sql/);
    const renamed = new Map(main);
    renamed.delete("0066_seances.sql");
    renamed.set("0067_seances.sql", "B");
    const problems = compareWithBase(main, renamed, now).join("\n");
    expect(problems).toMatch(/supprimée ou renommée : 0066_seances.sql/);
    expect(problems).toMatch(/Nouvelle migration numérotée : 0067_seances.sql/);
  });

  it("refuse une migration plus ancienne que la dernière de main, ou datée dans le futur", () => {
    expect(compareWithBase(main, new Map([...main, ["202612180900_vieille.sql", "D"]]), now).join()).toMatch(/plus ancienne/);
    expect(compareWithBase(main, new Map([...main, ["202701010000_futur.sql", "D"]]), now).join()).toMatch(/dans le futur/);
  });

  it("deux branches qui créent une migration la même minute : la seconde fusionnée est refusée", () => {
    const first = new Map([...main, ["202612191530_a.sql", "D"]]);
    expect(compareWithBase(first, new Map([...first, ["202612191530_b.sql", "E"]]), now).join()).toMatch(/en double/);
  });
});
