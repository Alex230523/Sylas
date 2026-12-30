import { describe, expect, it } from "vitest";
import { isGroceryCategory } from "@/domains/finances/groceries";

describe("budget des courses : catégories reconnues", () => {
  it("reconnaît les noms qui parlent de courses, accents et casse ignorés", () => {
    for (const name of ["Courses", "courses du foyer", "Alimentation", "Épicerie", "Supermarché", "Nourriture & boissons"])
      expect(isGroceryCategory(name), name).toBe(true);
  });

  it("ne prend pas un mot qui ressemble", () => {
    for (const name of ["Loisirs", "Parcours sportif", "Concours", "Restaurant", ""]) expect(isGroceryCategory(name), name).toBe(false);
  });
});
