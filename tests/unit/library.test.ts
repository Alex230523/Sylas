import { describe, expect, it } from "vitest";
import {
  authorSortKey,
  bookDimensions,
  fallbackSpineColor,
  genreFromSubjects,
  proposeShelving,
  reorder,
  shelfCells,
  shelfFill,
  shelfName,
  type ShelvingBook,
  type ShelvingShelf,
} from "@/domains/inventory/library-format";
import { genreJsonSchema, genreUserContent, parseGenreResult } from "@/ai/prompts/book-genre";
import { defaultLayout } from "@/domains/homestead/furniture";
import { catalog, panesFor } from "@/domains/homestead/plan-format";
import { parseBooksApi } from "@/connectors/openlibrary";

/** Lot 12 (ADR 0039) : genres, mesures des livres, étagères, pré-tri. Données fictives. */

describe("genre lu dans les sujets d'Open Library", () => {
  it("reconnaît un genre net, même noyé dans « Fiction »", () => {
    expect(genreFromSubjects(["Fiction", "Detective and mystery stories", "Paris (France), fiction"])).toBe("crime");
    expect(genreFromSubjects(["Science fiction", "Fiction"])).toBe("sf");
    expect(genreFromSubjects(["Cooking, French", "Recipes"])).toBe("cooking");
    expect(genreFromSubjects(["Bandes dessinées"])).toBe("comics");
    expect(genreFromSubjects(["Fiction"])).toBe("novel");
  });

  it("rend null quand c'est flou (rien de reconnu, ou deux genres à égalité) : Claude prend le relais", () => {
    expect(genreFromSubjects([])).toBeNull();
    expect(genreFromSubjects(["Accessible book", "Protected DAISY"])).toBeNull();
    expect(genreFromSubjects(["History", "Philosophy"])).toBeNull();
  });

  it("les sujets d'Open Library arrivent avec la fiche", () => {
    const book = parseBooksApi(
      { "ISBN:9780000000002": { title: "Un livre fictif", subjects: [{ name: " Gardening " }, { name: "Permaculture" }] } },
      "9780000000002",
    );
    expect(book?.subjects).toEqual(["Gardening", "Permaculture"]);
    expect(genreFromSubjects(book!.subjects)).toBe("nature");
  });
});

describe("Claude : genre d'un livre", () => {
  it("ne reçoit que le titre et les auteurs, encadrés comme donnée non fiable", () => {
    const content = genreUserContent({ title: "Le jardin fictif", authors: ["Jeanne Exemple"] });
    expect(content).toMatch(/^<livre>[\s\S]*<\/livre>$/);
    expect(content).toContain("Jeanne Exemple");
    expect(genreJsonSchema()).toMatchObject({ required: ["genre", "confidence"] });
  });

  it("refuse un genre hors liste", () => {
    expect(parseGenreResult({ genre: "nature", confidence: "low" })).toEqual({ genre: "nature", confident: false });
    expect(() => parseGenreResult({ genre: "astrologie", confidence: "high" })).toThrow();
  });
});

describe("mesures d'un livre", () => {
  it("estime l'épaisseur d'après les pages et la hauteur d'après la reliure", () => {
    expect(bookDimensions({ binding: "pocket", pages: 300, heightCm: null, thicknessMm: null })).toEqual({
      heightCm: 18,
      thicknessMm: 19,
      estimated: true,
    });
    expect(bookDimensions({ binding: "hardcover", pages: null, heightCm: null, thicknessMm: null }).thicknessMm).toBe(25);
  });

  it("garde les mesures saisies par Alex", () => {
    expect(bookDimensions({ binding: "large", pages: 120, heightCm: 34, thicknessMm: 22 })).toEqual({
      heightCm: 34,
      thicknessMm: 22,
      estimated: false,
    });
  });

  it("donne une couleur stable à un dos sans couverture, et un nom de famille pour l'ordre", () => {
    expect(fallbackSpineColor("Titre fictif")).toBe(fallbackSpineColor("Titre fictif"));
    expect(fallbackSpineColor("Titre fictif")).toMatch(/^#[0-9A-F]{6}$/);
    expect(authorSortKey(["Jeanne Émile Exemple"])).toBe("exemple");
    expect(authorSortKey(["Exemple, Jeanne"])).toBe("exemple");
    expect(authorSortKey([])).toBe("~");
  });
});

describe("meubles et étagères", () => {
  it("découpe un meuble en cases, planches de 2 cm déduites", () => {
    const cells = shelfCells({ w: 0.8, d: 0.3, h: 2 }, { columns: 1, rows: 6 });
    expect(cells).toHaveLength(6);
    expect(cells[0]).toEqual({ col: 0, row: 0, widthCm: 76, heightCm: 31, depthCm: 28 });
    expect(shelfCells({ w: 0.3, d: 0.3, h: 0.5 }, { columns: 12, rows: 20 })).toEqual([]);
  });

  it("propose une découpe d'après la taille, et nomme une case comme on la compte", () => {
    expect(defaultLayout({ w: 1.6, h: 2 })).toEqual({ columns: 2, rows: 6 });
    expect(shelfName({ col: 1, row: 2 }, 2)).toBe("Colonne 2, étagère 3");
    expect(shelfName({ col: 0, row: 0 }, 1)).toBe("Étagère 1");
  });

  it("dit la place prise, ce qui dépasse et les livres trop hauts", () => {
    const fill = shelfFill({ widthCm: 10, heightCm: 20 }, [
      { thicknessMm: 60, heightCm: 18 },
      { thicknessMm: 50, heightCm: 24 },
    ]);
    expect(fill).toMatchObject({ usedMm: 110, capacityMm: 100, overflowMm: 10, tooTall: 1 });
  });

  it("un meuble ouvre la fenêtre Rangement ; « Chez moi » n'a ni réseaux ni budget", () => {
    expect(panesFor("furniture", false)).toEqual(["overview", "storage"]);
    expect(panesFor("room", true, "home")).toEqual(["overview", "storage", "actions"]);
    expect(panesFor("room", true)).toContain("storage");
    const homeKinds = catalog("home").flatMap((g) => g.kinds.map((k) => k.kind));
    expect(homeKinds).toContain("building");
    expect(homeKinds).not.toContain("pool");
    expect(catalog().flatMap((g) => g.kinds.map((k) => k.kind))).not.toContain("furniture");
  });

  it("insère un livre à son rang, ou au bout", () => {
    expect(reorder(["a", "b", "c"], "d", 1)).toEqual(["a", "d", "b", "c"]);
    expect(reorder(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"]);
    expect(reorder(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(reorder([], "a", 5)).toEqual(["a"]);
  });
});

describe("proposition de rangement par genre", () => {
  const shelf = (id: string, row: number, genre: ShelvingShelf["genre"] = null, widthCm = 10, heightCm = 25): ShelvingShelf => ({
    id,
    furnitureOrder: 0,
    col: 0,
    row,
    widthCm,
    heightCm,
    genre,
  });
  const book = (
    id: string,
    genre: ShelvingBook["genre"],
    author: string,
    mm = 30,
    height = 22,
    shelfId: string | null = null,
  ): ShelvingBook => ({
    id,
    title: `Titre ${id}`,
    authors: [author],
    genre,
    thicknessMm: mm,
    heightCm: height,
    shelfId,
  });

  it("range un genre sur son étagère, par nom d'auteur, et donne une étagère libre aux autres genres", () => {
    const p = proposeShelving(
      [shelf("s1", 0, "history"), shelf("s2", 1), shelf("s3", 2)],
      [book("h2", "history", "Zed Exemple"), book("h1", "history", "Ana Abc"), book("c1", "cooking", "Léa Fictive")],
      { keepPlaced: false },
    );
    expect(p.placements.filter((x) => x.shelfId === "s1").map((x) => x.bookId)).toEqual(["h1", "h2"]);
    expect(p.placements.find((x) => x.bookId === "c1")).toMatchObject({ shelfId: "s2", position: 0 });
    expect(p.labels).toEqual([{ shelfId: "s2", genre: "cooking" }]);
    expect(p.unplaced).toEqual([]);
  });

  it("un genre qui déborde prend l'étagère libre suivante ; sans place, le livre reste à ranger", () => {
    const p = proposeShelving(
      [shelf("s1", 0, "novel"), shelf("s2", 1)],
      [book("a", "novel", "A", 60), book("b", "novel", "B", 60), book("c", "novel", "C", 60)],
      { keepPlaced: false },
    );
    expect(p.placements.map((x) => [x.bookId, x.shelfId])).toEqual([
      ["a", "s1"],
      ["b", "s2"],
    ]);
    expect(p.unplaced).toEqual([{ bookId: "c", reason: "no_room" }]);
  });

  it("un livre trop haut passe à une étagère plus haute, ou reste à ranger avec sa raison", () => {
    const p = proposeShelving(
      [shelf("s1", 0, "art", 10, 25), shelf("s2", 1, null, 10, 35)],
      [book("beau", "art", "A", 20, 32), book("geant", "art", "B", 20, 50)],
      { keepPlaced: false },
    );
    expect(p.placements).toEqual([{ bookId: "beau", shelfId: "s2", position: 0 }]);
    expect(p.unplaced).toEqual([{ bookId: "geant", reason: "too_tall" }]);
  });

  it("garde les livres déjà rangés et compte leur place", () => {
    const p = proposeShelving(
      [shelf("s1", 0, "novel")],
      [book("deja", "novel", "A", 80, 22, "s1"), book("neuf", "novel", "B", 15), book("trop", "novel", "C", 15)],
      { keepPlaced: true },
    );
    expect(p.placements).toEqual([{ bookId: "neuf", shelfId: "s1", position: 1 }]);
    expect(p.unplaced).toEqual([{ bookId: "trop", reason: "no_room" }]);
  });

  it("les livres sans genre vont à la fin, sur les étagères sans genre", () => {
    const p = proposeShelving([shelf("s1", 0, "novel"), shelf("s2", 1)], [book("x", null, "A"), book("n", "novel", "B")], {
      keepPlaced: false,
    });
    expect(p.withoutGenre).toBe(1);
    expect(p.placements.find((x) => x.bookId === "x")?.shelfId).toBe("s2");
  });
});
