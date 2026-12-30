import { describe, expect, it } from "vitest";
import { qrMatrix, qrPath } from "@/lib/qr";

/** Le QR code d'un consommable porte l'adresse de sa page : une adresse de SYLAS tient toujours dans un QR code. */
describe("QR code d'un consommable", () => {
  it("une adresse de page tient dans un QR code carré, et deux articles n'ont pas le même", () => {
    const url = (id: string) => `https://sylas.exemple.ts.net/inventaire/consommables/${id}`;
    const a = qrMatrix(url("11111111-1111-4111-8111-111111111111"))!;
    const b = qrMatrix(url("22222222-2222-4222-8222-222222222222"))!;
    expect(a.length).toBeGreaterThan(20);
    expect(a.every((row) => row.length === a.length)).toBe(true);
    expect(qrPath(a).d).not.toBe(qrPath(b).d);
    expect(qrPath(a).size).toBe(a.length + 8);
  });
});
