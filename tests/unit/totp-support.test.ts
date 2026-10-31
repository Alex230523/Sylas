import { describe, expect, it } from "vitest";
import { secretFromUri, totpCode } from "../support/totp";

/** L'outil de test TOTP suit les vecteurs officiels de la RFC 6238 (SHA-1). */
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // « 12345678901234567890 » en base32

describe("codes TOTP des tests", () => {
  it("donne les codes de la RFC 6238", () => {
    expect(totpCode(RFC_SECRET, 59_000, 30, 8)).toBe("94287082");
    expect(totpCode(RFC_SECRET, 1_111_111_109_000, 30, 8)).toBe("07081804");
    expect(totpCode(RFC_SECRET, 2_000_000_000_000, 30, 8)).toBe("69279037");
    expect(totpCode(RFC_SECRET, 59_000)).toBe("287082");
  });

  it("lit le secret d'une adresse otpauth", () => {
    expect(secretFromUri(`otpauth://totp/SYLAS:alex?secret=${RFC_SECRET}&issuer=SYLAS`)).toBe(RFC_SECRET);
    expect(() => secretFromUri("otpauth://totp/SYLAS:alex")).toThrow(/sans secret/);
  });
});
