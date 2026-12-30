import { describe, expect, it } from "vitest";
import { openLibraryService } from "@/lib/env";
import { createOpenLibrary, OpenLibraryUnavailableError, parseBooksApi, yearOf } from "@/connectors/openlibrary";
import { readBookPage, readWishPage } from "@/connectors/notion/inventory";
import type { NotionPage } from "@/connectors/notion/client";
import {
  bookFormatFromNotion,
  bookStatusFromNotion,
  formatIsbn,
  insuranceTotals,
  isValidIsbn10,
  isValidIsbn13,
  loanState,
  loanTaskTitle,
  normalizeIsbn,
  ratingFromNotion,
  readingDates,
  sniffImage,
  warrantyState,
  wishPriorityFromNotion,
} from "@/domains/inventory/format";
import { FAKE_COVER } from "../support/fake-openlibrary";

/** Inventaire (lot 8, ADR 0034) : fonctions pures, sans base ni réseau. Données fictives. */
const today = "2026-12-03";

describe("ISBN", () => {
  it("valide les ISBN-13 et ISBN-10, et convertit le 10 en 13", () => {
    expect(isValidIsbn13("9782070368228")).toBe(true);
    expect(isValidIsbn13("9782070368229")).toBe(false);
    expect(isValidIsbn10("207036822X")).toBe(true);
    expect(isValidIsbn10("080442957X")).toBe(true);
    expect(normalizeIsbn("2-07-036822-X")).toBe("9782070368228");
    expect(normalizeIsbn(" 978-2-07-036822-8 ")).toBe("9782070368228");
    expect(normalizeIsbn("080442957X")).toBe("9780804429573");
  });

  it("refuse ce qui n'est pas un livre : clé fausse, code de supermarché, longueur", () => {
    expect(normalizeIsbn("5410041001204")).toBeNull();
    expect(normalizeIsbn("2070368226")).toBeNull();
    expect(normalizeIsbn("12345")).toBeNull();
    expect(normalizeIsbn("")).toBeNull();
    expect(formatIsbn("9782070368228")).toBe("978-2-07036-822-8");
  });
});

describe("livres", () => {
  it("pose les dates de lecture sans jamais écraser une date donnée", () => {
    expect(readingDates("reading", { startedOn: null, finishedOn: null }, today)).toEqual({ startedOn: today, finishedOn: null });
    expect(readingDates("read", { startedOn: "2026-11-01", finishedOn: null }, today)).toEqual({
      startedOn: "2026-11-01",
      finishedOn: today,
    });
    expect(readingDates("read", { startedOn: null, finishedOn: "2026-10-10" }, today)).toEqual({
      startedOn: "2026-10-10",
      finishedOn: "2026-10-10",
    });
    expect(readingDates("to_read", { startedOn: "2026-01-01", finishedOn: null }, today)).toEqual({
      startedOn: "2026-01-01",
      finishedOn: null,
    });
  });

  it("reconnaît une image par ses octets (JPEG, PNG, WebP), rien d'autre", () => {
    expect(sniffImage(FAKE_COVER)).toBe("image/png");
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffImage(Buffer.from("%PDF-1.7"))).toBeNull();
  });
});

describe("objets, garanties et assurance", () => {
  it("dit où en est une garantie", () => {
    expect(warrantyState(null, today)).toBe("none");
    expect(warrantyState("2026-12-01", today)).toBe("expired");
    expect(warrantyState("2026-12-20", today)).toBe("ending");
    expect(warrantyState("2027-06-01", today)).toBe("active");
  });

  it("additionne la valeur par pièce, valeur notée d'abord, sinon prix d'achat", () => {
    const totals = insuranceTotals([
      { room: "Salon", valueCents: 150_000, priceCents: 100_000 },
      { room: "Salon", valueCents: null, priceCents: 20_000 },
      { room: " ", valueCents: null, priceCents: null },
      { room: "Garage", valueCents: 30_000, priceCents: null },
    ]);
    expect(totals).toEqual({
      rooms: [
        { room: "Salon", count: 2, valueCents: 170_000 },
        { room: "Garage", count: 1, valueCents: 30_000 },
        { room: "Sans pièce", count: 1, valueCents: 0 },
      ],
      totalCents: 200_000,
      unvalued: 1,
    });
  });
});

describe("prêts", () => {
  it("dit si un prêt est en cours, bientôt dû, en retard ou rendu", () => {
    expect(loanState({ dueOn: null, returnedOn: null }, today)).toBe("open");
    expect(loanState({ dueOn: "2026-12-05", returnedOn: null }, today)).toBe("due_soon");
    expect(loanState({ dueOn: "2026-12-20", returnedOn: null }, today)).toBe("open");
    expect(loanState({ dueOn: "2026-12-01", returnedOn: null }, today)).toBe("overdue");
    expect(loanState({ dueOn: "2026-12-01", returnedOn: "2026-12-02" }, today)).toBe("returned");
  });

  it("écrit la tâche de rappel dans le bon sens", () => {
    expect(loanTaskTitle("out", "Le Jardin fictif", "Sam")).toBe("Récupérer « Le Jardin fictif » chez Sam");
    expect(loanTaskTitle("in", "Perceuse", "Sam")).toBe("Rendre « Perceuse » à Sam");
    expect(loanTaskTitle("out", "x".repeat(200), "Sam").length).toBeLessThan(150);
  });
});

describe("Open Library", () => {
  it("lit une fiche (titre et sous-titre, auteurs, année, pages) et rien d'inventé", () => {
    const book = parseBooksApi(
      {
        "ISBN:9782070368228": {
          title: "Le Jardin",
          subtitle: "fictif",
          authors: [{ name: " Autrice  Exemple " }],
          publishers: [{ name: "Éditions Exemple" }],
          publish_date: "March 1972",
          number_of_pages: 320,
          cover: { medium: "https://covers.openlibrary.org/b/id/1-M.jpg" },
        },
      },
      "9782070368228",
    );
    expect(book).toEqual({
      title: "Le Jardin : fictif",
      authors: ["Autrice Exemple"],
      publisher: "Éditions Exemple",
      publishedYear: 1972,
      pages: 320,
      hasCover: true,
      subjects: [],
    });
    expect(parseBooksApi({}, "9782070368228")).toBeNull();
    expect(parseBooksApi({ "ISBN:9782070368228": { title: "" } }, "9782070368228")).toBeNull();
    expect(() => parseBooksApi("pas un objet", "9782070368228")).toThrow(OpenLibraryUnavailableError);
    expect(yearOf("12 mars 2003")).toBe(2003);
    expect(yearOf("sans date")).toBeNull();
  });

  it("suit la redirection d'une couverture vers archive.org, mais pas ailleurs", async () => {
    const calls: string[] = [];
    const responses: Record<string, Response | (() => Response)> = {};
    const fake = (async (url: string) => {
      calls.push(url);
      const r = responses[url];
      return typeof r === "function" ? r() : (r ?? new Response("", { status: 404 }));
    }) as unknown as typeof fetch;
    const ol = createOpenLibrary({ baseUrl: "https://openlibrary.org", coversUrl: "https://covers.openlibrary.org", fetch: fake });
    responses["https://covers.openlibrary.org/b/isbn/9782070368228-M.jpg?default=false"] = () =>
      new Response(null, { status: 302, headers: { location: "https://ia800.us.archive.org/view/1.jpg" } });
    responses["https://ia800.us.archive.org/view/1.jpg"] = () => new Response(FAKE_COVER);
    expect(await ol.cover("9782070368228")).toEqual({ bytes: FAKE_COVER, type: "image/png" });

    responses["https://covers.openlibrary.org/b/isbn/9781234567897-M.jpg?default=false"] = () =>
      new Response(null, { status: 302, headers: { location: "https://pirate.example.test/x.jpg" } });
    expect(await ol.cover("9781234567897")).toBeNull();
    expect(calls).not.toContain("https://pirate.example.test/x.jpg");

    responses["https://openlibrary.org/api/books?bibkeys=ISBN:9782070368228&format=json&jscmd=data"] = () =>
      new Response("", { status: 503 });
    await expect(ol.lookup("9782070368228")).rejects.toThrow(/503/);
    expect(await ol.lookup("123")).toBeNull();
  });

  it("se règle par l'environnement, ou se coupe", () => {
    expect(openLibraryService({})).toEqual({ baseUrl: "https://openlibrary.org", coversUrl: "https://covers.openlibrary.org" });
    expect(openLibraryService({ SYLAS_OPENLIBRARY_URL: "off" })).toBeUndefined();
    expect(openLibraryService({ SYLAS_OPENLIBRARY_URL: "http://127.0.0.1:3105/" })).toEqual({
      baseUrl: "http://127.0.0.1:3105",
      coversUrl: "http://127.0.0.1:3105",
    });
    expect(() => openLibraryService({ SYLAS_OPENLIBRARY_URL: "ftp://x" })).toThrow();
  });
});

describe("import Notion de la bibliothèque et de la wishlist", () => {
  const titles = async (ids: string[]) => ids.map((id) => ({ a1: "Autrice Exemple", g1: "Fantasy", c1: "Tech" })[id] ?? "");
  const page = (properties: NotionPage["properties"]): NotionPage => ({ id: "11111111-1111-4111-8111-111111111111", properties });
  const title = (t: string) => ({ type: "title", title: [{ plain_text: t }] });
  const select = (name: string) => ({ type: "select", select: { name } });

  it("traduit les libellés des deux modèles de bibliothèque", () => {
    expect(bookStatusFromNotion("Want to read")).toBe("to_read");
    expect(bookStatusFromNotion("Ready to Start")).toBe("to_read");
    expect(bookStatusFromNotion("Currently reading")).toBe("reading");
    expect(bookStatusFromNotion("Finished")).toBe("read");
    expect(bookStatusFromNotion("Wishlist")).toBe("wishlist");
    expect(bookStatusFromNotion("Autre")).toBeNull();
    expect(bookFormatFromNotion("Hardcover")).toBe("paper");
    expect(bookFormatFromNotion("Digital")).toBe("ebook");
    expect(bookFormatFromNotion("Audiobook")).toBe("audio");
    expect(ratingFromNotion("⭐️⭐️⭐️⭐️")).toBe(4);
    expect(ratingFromNotion("☆☆☆")).toBe(3);
    expect(ratingFromNotion("5/5")).toBe(5);
    expect(wishPriorityFromNotion("Alex très heureux")).toBe("high");
    expect(wishPriorityFromNotion("Alex Heureux")).toBe("medium");
    // 30/12/2026 : les cinq priorités d'Alex gardent chacune la leur.
    expect(wishPriorityFromNotion("Nécessité pour le travail")).toBe("work");
    expect(wishPriorityFromNotion("Utile pour objectif perso")).toBe("goal");
    expect(wishPriorityFromNotion("Un mot inconnu")).toBeNull();
    expect(wishPriorityFromNotion("Quand je serai riche")).toBe("someday");
  });

  it("lit un livre (auteurs en relation, genres, date de lecture) sans dater « aujourd'hui » ce qui ne l'est pas", async () => {
    const unknown: string[] = [];
    const book = await readBookPage(
      page({
        Name: title("Livre fictif"),
        Author: { type: "relation", relation: [{ id: "a1" }] },
        Genres: { type: "relation", relation: [{ id: "g1" }] },
        Status: { type: "status", status: { name: "Read" } },
        Format: select("Kindle Unlimited Plus"),
        "My Rating": select("☆☆☆☆"),
        "Date Read": { type: "date", date: { start: "2026-03-10" } },
        "Total Pages": { type: "number", number: 280 },
      }),
      titles,
      unknown,
      today,
    );
    expect(book).toMatchObject({
      title: "Livre fictif",
      authors: ["Autrice Exemple"],
      status: "read",
      format: "paper",
      rating: 4,
      pages: 280,
      finishedOn: "2026-03-10",
      notes: "Genres : Fantasy",
    });
    expect(unknown).toEqual(["Format : Kindle Unlimited Plus"]);

    const yearOnly = await readBookPage(
      page({
        Title: title("Autre livre"),
        Author: select("Auteur Fictif"),
        Status: { type: "status", status: { name: "Finished" } },
        "Year Finished": { type: "number", number: 2024 },
      }),
      titles,
      [],
      today,
    );
    expect(yearOnly).toMatchObject({ authors: ["Auteur Fictif"], status: "read", finishedOn: "2024-12-31" });
    const unread = await readBookPage(page({ Name: title("À lire") }), titles, [], today);
    expect(unread).toMatchObject({ status: "to_read", finishedOn: null });
    expect(await readBookPage(page({ Name: title("") }), titles, [], today)).toBeNull();
  });

  it("lit une envie (prix, priorité, catégorie, lien externe seulement)", async () => {
    const wish = await readWishPage(
      page({
        Name: title("Casque fictif"),
        Description: { type: "rich_text", rich_text: [{ plain_text: "Pour le train" }] },
        Price: { type: "number", number: 199 },
        Priority: select("Alex très heureux"),
        Category: { type: "relation", relation: [{ id: "c1" }] },
        Link: {
          type: "files",
          files: [
            { type: "file", file: { url: "https://s3.example.test/expire" } },
            { type: "external", name: "lien", external: { url: "https://boutique.example.test/casque" } },
          ],
        },
      }),
      titles,
      [],
    );
    expect(wish).toEqual({
      externalId: "11111111-1111-4111-8111-111111111111",
      name: "Casque fictif",
      notes: "Pour le train",
      price: 199,
      priority: "high",
      category: "Tech",
      categories: ["Tech"],
      url: "https://boutique.example.test/casque",
    });
  });
});
