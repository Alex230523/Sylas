import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodeQuotedPrintable, guessSeparator, openImportFile, type ImportTable } from "@/domains/crm/import-file";
import {
  completion,
  draftsOfCards,
  draftsOfTable,
  fieldOfHeader,
  guessMapping,
  readBirthday,
  readPhone,
  splitName,
  type Existing,
} from "@/domains/crm/import-rows";
import { ZipReader } from "@/lib/unzip";
import { zipStore } from "@/domains/crm/export";

/** Import de contacts (étape 16D) : lire un fichier, reconnaître ses colonnes, compléter sans remplacer. Données fictives. */
const table = (text: string | Buffer) => openImportFile(Buffer.isBuffer(text) ? text : Buffer.from(text)) as ImportTable;
const drafts = (text: string | Buffer) => {
  const t = table(text);
  const g = guessMapping(t.rows);
  return draftsOfTable(t, g.header, g.titles, g.mapping);
};

function workbook(sheet: string, shared = "", extra: [string, string][] = []) {
  return zipStore(
    (
      [
        [
          "xl/workbook.xml",
          `<workbook><sheets><sheet name="Vide" sheetId="1" r:id="r1"/><sheet name="Club &amp; amis" sheetId="2" r:id="r2"/><sheet name="Cachée" state="hidden" r:id="r2"/></sheets></workbook>`,
        ],
        [
          "xl/_rels/workbook.xml.rels",
          `<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="r2"/></Relationships>`,
        ],
        ["xl/worksheets/sheet1.xml", `<worksheet><sheetData/></worksheet>`],
        ["xl/worksheets/sheet2.xml", `<worksheet><sheetData>${sheet}</sheetData></worksheet>`],
        ["xl/sharedStrings.xml", `<sst>${shared}</sst>`],
        ...extra,
      ] as [string, string][]
    ).map(([name, text]) => [name, Buffer.from(text)] as [string, Buffer]),
  );
}

/** Une archive compressée, comme celles d'Excel (l'export de SYLAS, lui, ne compresse pas). */
function deflated(name: string, data: Buffer) {
  const [title, packed] = [Buffer.from(name), deflateRawSync(data)];
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(title.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt16LE(title.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + title.length + packed.length, 16);
  return Buffer.concat([local, title, packed, central, title, end]);
}

describe("ouvrir un fichier", () => {
  it("Excel : première feuille remplie, textes partagés, cellules vides, numéros en notation scientifique, date en jours", () => {
    const file = workbook(
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>GSM</t></is></c><c r="E1" t="inlineStr"><is><t>Anniversaire</t></is></c></row>
       <row r="2"/>
       <row r="4" spans="1:5"><c r="A4" t="s"><v>2</v></c><c r="B4" t="s"><v>3</v></c><c r="C4" s="2"/><c r="D4"><v>3.2470123456E10</v></c><c r="E4" s="3"><v>33010</v></c></row>`,
      `<si><t>Prénom</t></si><si><r><t>No</t></r><r><t>m</t></r><rPh sb="0"><t>x</t></rPh></si><si><t>Léa</t></si><si><t xml:space="preserve">D&#39;Essai &amp; fils</t></si>`,
    );
    const t = table(file);
    expect([t.sheets, t.sheet]).toEqual([["Vide", "Club & amis"], 1]);
    expect(t.rows.map((r) => r.line)).toEqual([1, 4]);
    expect(drafts(file)[0]).toMatchObject({
      line: 4,
      draft: {
        givenName: "Léa",
        familyName: "D'Essai & fils",
        phones: [{ label: "mobile", value: "+32470123456" }],
        birthday: { day: 17, month: 5, year: 1990 },
      },
      problems: [],
    });
  });

  it("un classeur compressé se lit ; abîmé, protégé ou étranger, il est refusé clairement", () => {
    const xml = Buffer.from("<a>" + "é".repeat(2000) + "</a>");
    const stored = workbook("");
    expect(new ZipReader(deflated("a.xml", xml)).text("a.xml")).toBe(xml.toString());
    expect(new ZipReader(stored).text("absent")).toBeNull();
    // Un petit fichier qui se déplie en 61 Mo s'arrête avant de remplir la mémoire.
    expect(() => new ZipReader(deflated("bombe", Buffer.alloc(61 * 1024 * 1024))).text("bombe")).toThrow("trop gros");
    expect(() => openImportFile(stored.subarray(0, stored.length - 30))).toThrow("abîmé");
    expect(() => openImportFile(zipStore([["photo.txt", xml]]))).toThrow("pas un classeur Excel");
    expect(() => openImportFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]))).toThrow(/\.xlsx/);
    expect(() => openImportFile(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toThrow("Choisis un fichier");
    expect(() => openImportFile(Buffer.alloc(0))).toThrow("vide");
    expect(() => openImportFile(Buffer.from("x"))).not.toThrow();
  });

  it("CSV : « ; » d'Excel, tabulations, accents de Windows et UTF-16", () => {
    expect([guessSeparator("a;b;c\n1,5;2;3"), guessSeparator("a\tb\nc\td"), guessSeparator('"a;b",c,d')]).toEqual([";", "\t", ","]);
    const text = "Prénom;Nom;Société\r\nZoé;Témoin;Atelier fictif\r\n";
    const expected = { givenName: "Zoé", familyName: "Témoin", organization: "Atelier fictif" };
    for (const bytes of [
      Buffer.from(text),
      Buffer.from(text, "latin1"),
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]),
    ])
      expect(drafts(bytes)[0]!.draft).toMatchObject(expected);
  });

  it("trop de lignes : refusé, jamais coupé en silence", () => {
    expect(() => table("Nom\n" + "Ada\n".repeat(2001))).toThrow("Au plus");
    expect(table("Nom\n" + "Ada\n".repeat(2000)).rows).toHaveLength(2001);
  });
});

describe("reconnaître les colonnes", () => {
  it("français, anglais, néerlandais, Google, Outlook ; une colonne d'accompagnement n'est pas lue", () => {
    const of = (h: string) => fieldOfHeader(h);
    expect(["Prénom", "First Name", "Voornaam", "Given Name"].map(of)).toEqual(Array(4).fill("givenName"));
    expect(["Courriel", "E-mail 1 - Value", "E-mail Address", "Adresse mail", "Mail pro"].map(of)).toEqual(Array(5).fill("email"));
    expect(["Tél.", "Mobile Phone", "GSM", "Phone 1 - Value", "Business Fax"].map(of)).toEqual(Array(5).fill("phone"));
    expect(["Société", "Organization Name", "Club"].map(of)).toEqual(Array(3).fill("organization"));
    expect(["Date de naissance", "Adresse", "CP", "Localité", "Étiquettes"].map(of)).toEqual([
      "birthday",
      "street",
      "postalCode",
      "city",
      "tags",
    ]);
    expect(["E-mail 1 - Label", "E-mail Display Name", "Phone 1 - Type", "Cotisation payée", ""].map(of)).toEqual(Array(5).fill(null));
  });

  it("titres précédés d'un en-tête de document ; « Nom » seul est un nom complet ; adresses devinées sans titre", () => {
    const late = guessMapping(table("Liste du club;;\nNom;Prénom;GSM\nTémoin;Léa;0470 12 34 56").rows);
    expect([late.header, late.mapping]).toEqual([1, ["familyName", "givenName", "phone"]]);
    expect(guessMapping(table("Nom;Mail\nLéa Témoin;lea@example.test").rows).mapping).toEqual(["fullName", "email"]);
    const bare = guessMapping(table("Léa;lea@example.test\nZoé;zoe@example.test").rows);
    expect([bare.header, bare.mapping, bare.titles[0]]).toEqual([-1, [null, "email"], "Colonne 1"]);
  });

  it("plusieurs adresses, libellés, étiquettes Google, adresse postale ; l'illisible est dit", () => {
    const [row] = drafts(
      'First Name,Last Name,E-mail 1 - Value,E-mail Work,Mobile Phone,Labels,Birthday,Street,Postcode,City\nLéa,Témoin,lea@example.test ::: LEA@example.test,"pro@example.test; pas une adresse",470123456,* myContacts ::: Club,31/02/1990,Rue Fictive 1,1000,Bruxelles',
    );
    expect(row!.draft).toMatchObject({
      emails: [
        { label: null, value: "lea@example.test" },
        { label: "travail", value: "pro@example.test" },
      ],
      phones: [{ label: "mobile", value: "0470123456" }],
      tags: ["club"],
      birthday: null,
      addresses: [{ street: "Rue Fictive 1", postalCode: "1000", city: "Bruxelles" }],
    });
    expect(row!.problems).toEqual(["adresse mail illisible : pas une adresse", "anniversaire illisible : 31/02/1990"]);
  });

  it("noms, dates et numéros écrits de plusieurs façons", () => {
    expect(splitName("Dupont, Jean")).toEqual({ givenName: "Jean", familyName: "Dupont" });
    expect(splitName("Léa Van den Essai")).toEqual({ givenName: "Léa", familyName: "Van den Essai" });
    const may17 = { day: 17, month: 5, year: 1990 };
    for (const v of ["17/05/1990", "1990-05-17", "17.5.1990", "17 mai 1990", "05/17/1990", "33010"]) expect(readBirthday(v)).toEqual(may17);
    expect(readBirthday("1er août")).toEqual({ day: 1, month: 8, year: null });
    for (const v of ["17/05/90", "hier", "30/02/2000", "12"]) expect(readBirthday(v)).toBeNull();
    expect(["32470123456", "0470/12.34.56", "bureau", "24123456", "470 12 34 56"].map(readPhone)).toEqual([
      "+32470123456",
      "0470/12.34.56",
      null,
      "024123456",
      "0470 12 34 56",
    ]);
  });
});

describe("vCard", () => {
  it("plusieurs cartes, groupes ignorés, vieux Android en quoted-printable", () => {
    const text = [
      "BEGIN:VCARD",
      "VERSION:2.1",
      "N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:T=C3=A9moin;L=C3=A9=",
      "a;;;",
      "TEL;CELL:0470123456",
      "END:VCARD",
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:Club fictif",
      "X-ADDRESSBOOKSERVER-KIND:group",
      "END:VCARD",
      "BEGIN:VCARD",
      "VERSION:4.0",
      "FN:Zoé Essai",
      "EMAIL;TYPE=work:zoe@example.test",
      "URL:https://www.linkedin.com/in/zoe-essai",
      "END:VCARD",
    ].join("\r\n");
    const file = openImportFile(Buffer.from(text));
    if (file.format !== "vcf") throw new Error("vCard attendue");
    expect([file.cards.length, file.groups]).toEqual([2, 1]);
    const [lea, zoe] = draftsOfCards(file.cards);
    expect(lea!.draft).toMatchObject({ givenName: "Léa", familyName: "Témoin", phones: [{ label: "mobile", value: "0470123456" }] });
    expect(zoe!.draft).toMatchObject({
      givenName: "Zoé",
      familyName: "Essai",
      emails: [{ label: "travail", value: "zoe@example.test" }],
      linkedinUrl: "https://www.linkedin.com/in/zoe-essai",
    });
    expect(decodeQuotedPrintable("NOTE;ENCODING=QUOTED-PRINTABLE:a=0D=0Ab")).toBe("NOTE:a\\nb");
  });
});

describe("compléter une fiche", () => {
  const existing: Existing = {
    givenName: "Léa",
    familyName: null,
    organization: "Atelier",
    jobTitle: null,
    emails: [{ label: "perso", value: "lea@example.test" }],
    phones: [{ label: "mobile", value: "0470 12 34 56" }],
    addresses: [],
    birthday: null,
    notes: "à garder",
    tags: ["club"],
    linkedinUrl: null,
  };
  it("ajoute ce qui manque, ne remplace rien et dit ce qui diffère", () => {
    const [row] = drafts(
      "Prénom;Nom;Société;Mail;GSM;Notes;Tags\nLEA;Témoin;Autre;Lea@example.test, lea2@example.test;+32 470 12 34 56;autre note;club, bureau",
    );
    const plan = completion(existing, row!.draft);
    expect(plan.patch).toEqual({
      familyName: "Témoin",
      emails: [...existing.emails, { label: null, value: "lea2@example.test" }],
      tags: ["club", "bureau"],
    });
    expect(plan.added).toEqual(["nom", "lea2@example.test", "étiquette bureau"]);
    expect(plan.kept).toEqual(["organisation", "notes"]);
  });
});
