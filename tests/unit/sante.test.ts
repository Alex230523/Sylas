import { describe, expect, it } from "vitest";
import { decryptBytes, encryptBytes, generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import {
  daysOfStock,
  formatDose,
  formatSchedule,
  formatSlot,
  GENERIC_TITLES,
  slotTimesOn,
  treatmentItemTitle,
} from "@/domains/health/format";
import { HEALTH_CONTEXT, open, seal } from "@/domains/health/secure";

/** Règles pures du module Santé (ADR 0024) et chiffrement des fichiers du coffre. */
const keyring = parseKeyring(`k1:${generateKey()}`);

describe("posologie", () => {
  it("accorde l'unité et écrit les décimales à la belge", () => {
    expect(formatDose(1, "comprime")).toBe("1 comprimé");
    expect(formatDose(2, "gelule")).toBe("2 gélules");
    expect(formatDose(0.5, "ml")).toBe("0,5 ml");
    expect(formatDose(1.5, "sachet")).toBe("1,5 sachets");
  });

  it("décrit le rythme : tous les jours, certains jours, au besoin", () => {
    expect(formatSchedule(["21:00", "08:00"], [])).toBe("tous les jours à 08:00, 21:00");
    expect(formatSchedule(["08:00"], [4, 0, 2])).toBe("lun., mer., ven. à 08:00");
    expect(formatSchedule(["08:00"], [0, 1, 2, 3, 4, 5, 6])).toBe("tous les jours à 08:00");
    expect(formatSchedule([], [])).toBe("au besoin");
  });

  it("nomme un créneau sans dire ce qu'on y prend", () => {
    expect(formatSlot("08:00")).toBe("8 h");
    expect(formatSlot("21:30")).toBe("21 h 30");
  });
});

describe("créneaux d'un jour", () => {
  const base = { active: true, times: ["21:00", "08:00"], weekdays: [] as number[], startsOn: "2026-12-01", endsOn: "2026-12-31" };

  it("donne les heures triées, seulement entre le début et la fin", () => {
    expect(slotTimesOn(base, "2026-12-03")).toEqual(["08:00", "21:00"]);
    expect(slotTimesOn(base, "2026-11-30")).toEqual([]);
    expect(slotTimesOn(base, "2027-01-01")).toEqual([]);
    expect(slotTimesOn({ ...base, endsOn: null }, "2027-06-01")).toEqual(["08:00", "21:00"]);
  });

  it("respecte les jours de la semaine (0 = lundi) et l'arrêt du traitement", () => {
    // Le 3 décembre 2026 est un jeudi (3), le 7 un lundi (0).
    expect(slotTimesOn({ ...base, weekdays: [0] }, "2026-12-03")).toEqual([]);
    expect(slotTimesOn({ ...base, weekdays: [0] }, "2026-12-07")).toEqual(["08:00", "21:00"]);
    expect(slotTimesOn({ ...base, active: false }, "2026-12-03")).toEqual([]);
  });
});

describe("stock", () => {
  it("compte les jours restants au rythme prévu", () => {
    expect(daysOfStock(30, 1, ["08:00"], [])).toBe(30);
    expect(daysOfStock(30, 1, ["08:00", "20:00"], [])).toBe(15);
    // 3 prises par semaine : 6 comprimés durent 14 jours.
    expect(daysOfStock(6, 1, ["08:00"], [0, 2, 4])).toBe(14);
    expect(daysOfStock(null, 1, ["08:00"], [])).toBeNull();
    expect(daysOfStock(10, 1, [], [])).toBeNull();
  });
});

describe("discrétion", () => {
  it("donne un titre générique aux traitements discrets", () => {
    expect(treatmentItemTitle("Somnifère X", true)).toBe(GENERIC_TITLES.treatment);
    expect(treatmentItemTitle("Vitamine D", false)).toBe("Vitamine D");
  });
});

describe("chiffrement des champs de santé", () => {
  it("lie chaque chiffré à sa ligne et à sa colonne", () => {
    const sealed = seal(keyring, "Ibuprofène 400", HEALTH_CONTEXT.treatmentName("a"))!;
    expect(sealed).not.toContain("Ibuprof");
    expect(open(keyring, sealed, HEALTH_CONTEXT.treatmentName("a"))).toBe("Ibuprofène 400");
    // Recopié sur une autre ligne, ou dans une autre colonne : illisible.
    expect(() => open(keyring, sealed, HEALTH_CONTEXT.treatmentName("b"))).toThrow();
    expect(() => open(keyring, sealed, HEALTH_CONTEXT.treatmentDetails("a"))).toThrow();
  });

  it("laisse vide ce qui est vide", () => {
    expect(seal(keyring, "", "c")).toBeNull();
    expect(seal(keyring, null, "c")).toBeNull();
    expect(open(keyring, null, "c")).toBeNull();
  });
});

describe("chiffrement d'un fichier (coffre des documents)", () => {
  const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(4096, 7)]);

  it("restitue les octets d'origine et ne laisse rien lisible", () => {
    const sealed = encryptBytes(keyring, pdf, "documents:file:x");
    expect(sealed.includes(Buffer.from("%PDF"))).toBe(false);
    expect(sealed.length).toBe(pdf.length + 2 + 2 + 12 + 16);
    expect(decryptBytes(keyring, sealed, "documents:file:x").equals(pdf)).toBe(true);
  });

  it("refuse un fichier altéré, déplacé ou d'un format inconnu", () => {
    const sealed = encryptBytes(keyring, pdf, "documents:file:x");
    expect(() => decryptBytes(keyring, sealed, "documents:file:y")).toThrow(/refusé/);
    const altered = Buffer.from(sealed);
    altered[altered.length - 1] = altered[altered.length - 1]! ^ 1;
    expect(() => decryptBytes(keyring, altered, "documents:file:x")).toThrow(/refusé/);
    expect(() => decryptBytes(keyring, Buffer.from([9, 0]), "documents:file:x")).toThrow(/format inconnu/);
    expect(() => decryptBytes(keyring, sealed.subarray(0, 10), "documents:file:x")).toThrow(/tronqué/);
  });

  it("reste lisible après une rotation de clé (ancienne clé gardée en second)", () => {
    const old = parseKeyring(`k1:${generateKey()}`);
    const sealed = encryptBytes(old, pdf, "documents:file:x");
    const rotated = parseKeyring(`k2:${generateKey()},k1:${[...old.keys.values()][0]!.toString("base64")}`);
    expect(decryptBytes(rotated, sealed, "documents:file:x").equals(pdf)).toBe(true);
    expect(() => decryptBytes(parseKeyring(`k2:${generateKey()}`), sealed, "documents:file:x")).toThrow(/absente du trousseau/);
  });
});
