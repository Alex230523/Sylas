import { describe, expect, it } from "vitest";
import { decryptField, encryptField, generateKey, needsReencryption, parseKeyring, safeEqual, sha256 } from "@/lib/crypto/field-encryption";

/** Chiffrement des champs sensibles (ADR 0007) : AES-256-GCM, contexte lié, rotation des clés. */
const k1 = generateKey();
const k2 = generateKey();

describe("trousseau de clés", () => {
  it("prend la première clé comme clé active", () => {
    const keyring = parseKeyring(`k2:${k2}, k1:${k1}`);
    expect(keyring.activeId).toBe("k2");
    expect([...keyring.keys.keys()]).toEqual(["k2", "k1"]);
  });

  it("refuse les clés mal formées", () => {
    expect(() => parseKeyring("")).toThrow(/aucune clé/);
    expect(() => parseKeyring(k1)).toThrow(/identifiant:clé/);
    expect(() => parseKeyring(`K1:${k1}`)).toThrow(/invalide/);
    expect(() => parseKeyring("k1:Y291cnRl")).toThrow(/32 octets/);
    expect(() => parseKeyring(`k1:${k1},k1:${k2}`)).toThrow(/en double/);
  });
});

describe("chiffrement d'un champ", () => {
  const keyring = parseKeyring(`k1:${k1}`);

  it("restitue le texte d'origine, sans jamais le laisser lisible", () => {
    const secret = "mot-de-passe-d'application é";
    const payload = encryptField(keyring, secret, "connector:icloud:secrets");
    expect(payload).toMatch(/^v1\.k1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(payload).not.toContain("mot-de-passe");
    expect(decryptField(keyring, payload, "connector:icloud:secrets")).toBe(secret);
  });

  it("produit un chiffré différent à chaque fois (IV aléatoire)", () => {
    expect(encryptField(keyring, "x", "c")).not.toBe(encryptField(keyring, "x", "c"));
  });

  it("refuse un chiffré déplacé vers un autre contexte (autre connecteur)", () => {
    const payload = encryptField(keyring, "jeton", "connector:icloud:secrets");
    expect(() => decryptField(keyring, payload, "connector:gmail:secrets")).toThrow(/refusé/);
  });

  it("refuse une donnée modifiée", () => {
    const parts = encryptField(keyring, "jeton", "c").split(".");
    const ciphertext = Buffer.from(parts[4]!, "base64url");
    ciphertext[0] = ciphertext[0]! ^ 1;
    parts[4] = ciphertext.toString("base64url");
    expect(() => decryptField(keyring, parts.join("."), "c")).toThrow(/refusé/);
    expect(() => decryptField(keyring, "v0.k1.a.b.c", "c")).toThrow(/format inconnu/);
  });

  it("relit les anciens chiffrés après une rotation et signale ceux à re-chiffrer", () => {
    const old = encryptField(keyring, "ancien", "c");
    const rotated = parseKeyring(`k2:${k2},k1:${k1}`);
    expect(decryptField(rotated, old, "c")).toBe("ancien");
    expect(needsReencryption(rotated, old)).toBe(true);
    expect(needsReencryption(rotated, encryptField(rotated, "neuf", "c"))).toBe(false);
    // Une clé retirée du trousseau rend ses chiffrés illisibles, avec un message clair.
    expect(() => decryptField(parseKeyring(`k2:${k2}`), old, "c")).toThrow(/absente du trousseau/);
  });
});

describe("empreintes et comparaisons", () => {
  it("calcule une empreinte SHA-256 et compare à temps constant", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(safeEqual("jeton", "jeton")).toBe(true);
    expect(safeEqual("jeton", "jeton2")).toBe(false);
    expect(safeEqual("", "x")).toBe(false);
  });
});
