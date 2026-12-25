import { describe, expect, it } from "vitest";
import { featuredBooks } from "../../src/domains/inventory/format";

const book = (id: string, status: string, day: string) => ({ id, status, createdAt: new Date(`${day}T10:00:00Z`) });

describe("livres mis en avant sur la vue d'ensemble", () => {
  it("les lectures en cours d'abord, puis les derniers ajoutés, sans doublon", () => {
    const books = [
      book("ancien", "read", "2025-01-01"),
      book("recent", "to_read", "2026-12-20"),
      book("en-cours", "reading", "2026-03-01"),
      book("milieu", "read", "2026-06-01"),
    ];
    expect(featuredBooks(books).map((b) => b.id)).toEqual(["en-cours", "recent", "milieu", "ancien"]);
    expect(featuredBooks(books, 2).map((b) => b.id)).toEqual(["en-cours", "recent"]);
    expect(featuredBooks([])).toEqual([]);
    // La liste reçue n'est pas réordonnée sur place.
    expect(books[0]!.id).toBe("ancien");
  });
});
