import { describe, expect, it } from "vitest";
import { comparator, searchTokens, type DirectoryEntry } from "@/domains/crm/directory";
import { directoryFilter, directorySearch, exportQuery } from "@/domains/crm/directory-query";
import { safeCell, toCsv, toPdf, toXlsx, zipStore } from "@/domains/crm/export";

const entry = (over: Partial<DirectoryEntry>): DirectoryEntry => ({
  id: over.id ?? "00000000-0000-4000-8000-000000000000",
  displayName: "Sans Nom",
  nickname: null,
  givenName: null,
  familyName: null,
  jobTitle: null,
  organization: null,
  organizationId: null,
  tags: [],
  emails: [],
  phones: [],
  primaryContact: null,
  favorite: false,
  important: false,
  projects: [],
  relation: null,
  city: null,
  lastExchangeAt: null,
  lastMetAt: null,
  nextMeetingAt: null,
  photo: null,
  createdAt: new Date("2026-01-01"),
  birthday: null,
  nextBirthday: null,
  contactDueOn: null,
  ...over,
});

describe("recherche de l'annuaire", () => {
  it("découpe la requête en mots sans accents ; un numéro reste entier", () => {
    expect(searchTokens("Élodie  MARTIN").map((t) => t.text)).toEqual(["elodie", "martin"]);
    expect(searchTokens("0470 12 34 56")).toEqual([{ text: "0470123456", digits: "70123456" }]);
    expect(searchTokens("+32 470 12 34 56")[0]!.digits).toBe("70123456");
    expect(searchTokens("")).toEqual([]);
  });
});

describe("tri stable", () => {
  const a = entry({ id: "a", displayName: "Anne Zed", givenName: "Anne", familyName: "Zed", lastExchangeAt: new Date("2026-05-01") });
  const b = entry({ id: "b", displayName: "Zoé Abel", givenName: "Zoé", familyName: "Abel" });
  const c = entry({ id: "c", displayName: "Marc Moyen", givenName: "Marc", familyName: "Moyen", lastExchangeAt: new Date("2026-06-01") });
  it("met les favoris devant, puis suit le tri choisi", () => {
    const star = entry({ id: "s", displayName: "Yann Zuzu", givenName: "Yann", familyName: "Zuzu", favorite: true });
    const star2 = entry({ id: "t", displayName: "Alix Young", givenName: "Alix", familyName: "Young", favorite: true });
    expect([a, star, b, c, star2].sort(comparator("name")).map((e) => e.id)).toEqual(["t", "s", "b", "c", "a"]);
    expect([a, star, b, c].sort(comparator("last_exchange")).map((e) => e.id)).toEqual(["s", "c", "a", "b"]);
  });
  it("par nom, par prénom, et valeurs inconnues en fin de liste", () => {
    expect([a, b, c].sort(comparator("name")).map((e) => e.id)).toEqual(["b", "c", "a"]);
    expect([a, b, c].sort(comparator("first_name")).map((e) => e.id)).toEqual(["a", "c", "b"]);
    expect([a, b, c].sort(comparator("last_exchange")).map((e) => e.id)).toEqual(["c", "a", "b"]);
  });
});

describe("état de l'annuaire dans l'adresse", () => {
  it("lit les filtres, écarte les valeurs inconnues et ne garde que les clés de l'annuaire", () => {
    const filter = directoryFilter({ vue: "favoris", projets: "tigerstorm,<script>", canaux: "mail,fax", tri: "nimporte", q: " Léa " });
    expect(filter).toMatchObject({ favorites: true, projects: ["tigerstorm"], channels: ["mail"], q: "Léa" });
    expect(filter.sort).toBeUndefined();
    expect(directorySearch({ vue: "tous", q: "x", autre: "y" }).toString()).toBe("q=x");
  });
  it("prépare un export : portée, format et identifiants valides seulement", () => {
    const q = exportQuery(new URLSearchParams("format=vcf&portee=selection&ids=00000000-0000-4000-8000-000000000001,pas-un-id"));
    expect(q).toMatchObject({ format: "vcf", scope: "selection", ids: ["00000000-0000-4000-8000-000000000001"] });
    expect(exportQuery(new URLSearchParams("portee=tout")).scope).toBe("all");
  });
});

describe("fichiers d'export", () => {
  it("neutralise les formules et met en forme le CSV (BOM, guillemets, CRLF)", () => {
    expect(safeCell("=1+1")).toBe("'=1+1");
    expect(safeCell("+32 470")).toBe("'+32 470");
    expect(safeCell("Élodie")).toBe("Élodie");
    expect(toCsv(["Nom", "Note"], [["A, B", 'dit "oui"']])).toBe('\uFEFFNom,Note\r\n"A, B","dit ""oui"""\r\n');
  });
  it("écrit une archive ZIP lisible : signatures, nombre d'entrées et contenu", () => {
    const zip = zipStore([
      ["a.txt", Buffer.from("bonjour")],
      ["b/c.xml", Buffer.from("<x/>")],
    ]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const end = zip.length - 22;
    expect(zip.readUInt32LE(end)).toBe(0x06054b50);
    expect(zip.readUInt16LE(end + 10)).toBe(2);
    expect(zip.toString("utf8")).toContain("bonjour");
    const xlsx = toXlsx(["Téléphone"], [["0470 12 34 56"]]);
    expect(xlsx.toString("utf8")).toContain('<t xml:space="preserve">0470 12 34 56</t>');
  });
  it("pagine le PDF et garde les accents de Latin-1", () => {
    const rows = Array.from({ length: 70 }, (_, i) => [`Personne ${i}`, "Élodie"]);
    const pdf = toPdf("Contacts", ["Nom", "Prénom"], rows, [200, 200]).toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("/Count 3");
    expect(pdf).toContain("Page 3 / 3");
    expect(pdf).toContain("\u00C9lodie");
  });
});
