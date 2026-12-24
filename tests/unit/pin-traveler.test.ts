import { describe, expect, it } from "vitest";
import { mentionsIn, normName, parseCivilDate, parsePinTravelerExport, pinFingerprint, readTable } from "@/domains/travel/pin-traveler";

/** Lecture des exports Pin Traveler (atlas) : pure, sur des lieux fictifs. */
const PINS =
  "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description";
const TRIPS =
  "Name,Trip Name,Start Date,End Date,Nights,ISO Code,Local Country,State Short Name,State Long Name,Latitude,Longitude,Distance From Home (in meters),Description";
const parse = (name: string, text: string) => parsePinTravelerExport([{ name, text }]);
const codes = (r: ReturnType<typeof parse>) => r.anomalies.map((a) => a.code);

describe("tableau CSV", () => {
  it("lit virgule, point-virgule et tabulation, avec ou sans BOM, guillemets et champs sur plusieurs lignes", () => {
    expect(readTable('\uFEFFa,b\n\n"x, y","il a dit ""oui"""\n').rows.map((r) => r.cells)).toEqual([
      ["a", "b"],
      ["x, y", 'il a dit "oui"'],
    ]);
    expect(readTable("a;b\r\n1,5;2\r\n")).toMatchObject({ delimiter: ";", rows: [{ line: 1 }, { line: 2, cells: ["1,5", "2"] }] });
    expect(readTable("a\tb\n1\t2").delimiter).toBe("\t");
    const multi = readTable('a,b\n"ligne 1\nligne 2",x\nfin,y\n');
    expect(multi.rows.map((r) => r.line)).toEqual([1, 2, 4]);
    expect(multi.rows[1]!.cells[0]).toBe("ligne 1\nligne 2");
  });
});

describe("dates civiles", () => {
  it("garde le jour écrit, quel que soit le fuseau annoncé", () => {
    expect(parseCivilDate("2025-09-15 00:00:00 +0000")).toEqual({ date: "2025-09-15", ambiguous: false });
    expect(parseCivilDate("26 Sep 2025").date).toBe("2025-09-26");
    expect(parseCivilDate("1er août 2024").date).toBe("2024-08-01");
    expect(parseCivilDate("September 3, 2025").date).toBe("2025-09-03");
    expect(parseCivilDate("29 Feb 2024").date).toBe("2024-02-29");
    expect(parseCivilDate("29 Feb 2025").date).toBeNull();
  });

  it("signale une date où jour et mois s'échangent, et tranche les autres", () => {
    expect(parseCivilDate("03/04/2025")).toEqual({ date: "2025-04-03", ambiguous: true });
    expect(parseCivilDate("25/04/2025")).toEqual({ date: "2025-04-25", ambiguous: false });
    expect(parseCivilDate("04/25/2025")).toEqual({ date: "2025-04-25", ambiguous: false });
    expect(parseCivilDate("bientôt").date).toBeNull();
  });
});

describe("épingles", () => {
  it("distingue zéro, vide et invalide ; garde les libellés d'origine et la distance comme indication", () => {
    const r = parse(
      "userPins.csv",
      [
        PINS,
        '"Ville Été","be","Belgium","","","","","50.5","4.5","false","1234.5","0","","x","note"',
        '"Souhait","PT","Portugal","","","","","38.7","-9.1","true","","","",""',
        '"Sans GPS","FR","France","","","","","","","peut-être","","2","",""',
        '"","FR","France","","","","","1","1","false","","","",""',
        '"Hors globe","ZZ","Nulle part","","","","","95","4","false","","","",""',
      ].join("\n"),
    );
    expect(r.files[0]).toMatchObject({ kind: "pins", dataRows: 5 });
    expect(r.pins).toHaveLength(4);
    const [ville, souhait, sansGps, hors] = r.pins;
    expect(ville).toMatchObject({
      countryCode: "BE",
      isoRaw: "be",
      wishlisted: false,
      visits: 0,
      savedPlaces: null,
      wishlistedPlaces: null,
      distanceFromHomeM: 1234.5,
      description: "note",
    });
    expect(souhait).toMatchObject({ wishlisted: true, visits: null });
    expect(sansGps).toMatchObject({ latitude: null, longitude: null, wishlisted: null, visits: 2 });
    expect(hors).toMatchObject({ countryCode: null, latitude: null });
    expect(codes(r)).toEqual(
      expect.arrayContaining(["count_invalid", "wishlist_invalid", "name_missing", "country_unknown", "coordinates_invalid"]),
    );
    expect(r.anomalies.find((a) => a.code === "name_missing")).toMatchObject({ file: "userPins.csv", line: 5, severity: "error" });
  });

  it("ne confond pas pays, région et ville", () => {
    const r = parse(
      "userPins.csv",
      [
        PINS,
        '"Luxembourg","LU","Luxembourg","","","","","49.77","6.08","false","","0","0","0",""',
        '"Luxembourg","LU","Luxembourg","","","","","49.61","6.12","false","","0","0","0",""',
        '"Quebec","CA","Canada","","QC","Quebec","","52.9","-73.5","false","","0","0","0",""',
        '"Parc national fictif","CA","Canada","","","","","46","-71","false","","0","0","0",""',
      ].join("\n"),
    );
    expect(r.pins.map((p) => p.kind)).toEqual(["country", "city", "region", "nature"]);
  });

  it("garde les homonymes et les repères superposés, demande une décision pour un doublon probable", () => {
    const r = parse(
      "userPins.csv",
      [
        PINS,
        '"Valdor","BE","Belgium","","","","","50.0884","4.2970","false","","0","0","0",""',
        '"Valdor","BE","Belgium","","","","","50.0470","4.3221","false","","0","0","0",""',
        '"Port-Azur","BE","Belgium","","","","","51.0962794","2.5905629","false","","0","0","0",""',
        '"Port-Azur","BE","Belgium","","","","","51.096303","2.5905441","false","","0","0","0",""',
        '"Chebra","TN","Tunisia","","","","","34.2","7.9","false","","0","0","0",""',
        '"Tamra","TN","Tunisia","","","","","34.2","7.9","false","","0","0","0",""',
        '"Chebra","TN","Tunisia","","","","","34.2","7.9","false","","0","0","0",""',
      ].join("\n"),
    );
    expect(r.pins).toHaveLength(7);
    expect(r.groups.homonyms).toEqual([[pinFingerprint("BE", "Valdor", 50.0884, 4.297), pinFingerprint("BE", "Valdor", 50.047, 4.3221)]]);
    expect(r.groups.probable).toHaveLength(1);
    expect(r.groups.superposed).toEqual([[pinFingerprint("TN", "Chebra", 34.2, 7.9), pinFingerprint("TN", "Tamra", 34.2, 7.9)]]);
    expect(r.groups.exact).toHaveLength(1);
  });

  it("accepte un export vide, zéro ou une ligne, des colonnes inconnues, et refuse un fichier étranger", () => {
    expect(parse("userPlaces.csv", `${PINS}\n\n`).files[0]).toMatchObject({ kind: "places", dataRows: 0 });
    expect(codes(parse("userPlaces.csv", `${PINS}\n\n`))).toEqual(["file_empty"]);
    const extra = parse("pins.csv", `${PINS},Color\n"Seule","IT","Italy","","","","","45","9","false","","0","0","0","","bleu"`);
    expect(extra.pins).toHaveLength(1);
    expect(extra.files[0]!.unknownColumns).toEqual(["color"]);
    expect(codes(parse("notes.csv", "a,b\n1,2"))).toEqual(["file_unknown"]);
    expect(parse("vide.csv", "").files[0]).toMatchObject({ kind: null, dataRows: 0 });
  });

  it("donne la même empreinte de contenu à un fichier réordonné", () => {
    const a = '"A","IT","Italy","","","","","45","9","false","","0","0","0",""';
    const b = '"B","IT","Italy","","","","","46","9","false","","0","0","0",""';
    const one = parse("p.csv", [PINS, a, b].join("\n")).files[0]!;
    const two = parse("p.csv", [PINS, b, a].join("\n")).files[0]!;
    expect(one.contentKey).toBe(two.contentKey);
    expect(one.sha256).not.toBe(two.sha256);
  });
});

describe("voyages", () => {
  const header = '"Nord → Sud","","2025-09-15 00:00:00 +0000","26 Sep 2025","","","","","","","","",""';
  const stop = (name: string, from: string, to: string, nights: string, lat = "35.7") =>
    `"${name}","","${from}","${to}","${nights}","MA","Morocco","","","${lat}","-5.8","","Une note « entière », avec l’apostrophe"`;

  it("fait de la première ligne l'en-tête du voyage : ni quatrième destination, ni étape en 0,0", () => {
    const r = parse(
      "userTrips 2.csv",
      [TRIPS, "", header, stop("Tanja", "15 Sep 2025", "18 Sep 2025", "3"), stop("Titwan", "18 Sep 2025", "26 Sep 2025", "8", "35.5")].join(
        "\n",
      ),
    );
    expect(r.files[0]!.kind).toBe("trips");
    expect(r.trips).toHaveLength(1);
    expect(r.trips[0]).toMatchObject({ title: "Nord → Sud", startsOn: "2025-09-15", endsOn: "2025-09-26", nights: 11 });
    expect(r.trips[0]!.stops.map((s) => [s.name, s.computedNights])).toEqual([
      ["Tanja", 3],
      ["Titwan", 8],
    ]);
    expect(r.trips[0]!.stops[0]!.description).toBe("Une note « entière », avec l’apostrophe");
    expect(r.trips[0]!.stops[0]!.fingerprint).toBe(pinFingerprint("MA", "Tanja", 35.7, -5.8));
    expect(r.anomalies).toEqual([]);
  });

  it("signale des nuits qui ne suivent pas les dates, une étape hors du voyage et une étape sans position — sans les rattacher", () => {
    const r = parse(
      "trips.csv",
      [
        TRIPS,
        header,
        stop("Tanja", "15 Sep 2025", "18 Sep 2025", "5"),
        stop("Ailleurs", "1 Nov 2025", "3 Nov 2025", "2"),
        '"Incomplète","","20 Sep 2025","21 Sep 2025","1","MA","Morocco","","","","","",""',
        '"Sans dates","","","","","","","","","","","",""',
        stop("Orpheline", "20 Sep 2025", "21 Sep 2025", "1"),
      ].join("\n"),
    );
    expect(r.trips).toHaveLength(1);
    expect(r.trips[0]!.stops.map((s) => s.name)).toEqual(["Tanja"]);
    expect(codes(r)).toEqual(["nights_mismatch", "stop_orphan", "stop_incomplete", "trip_dates_invalid", "stop_orphan"]);
  });

  it("sépare plusieurs voyages, y compris à cheval sur deux années", () => {
    const r = parse(
      "trips.csv",
      [
        TRIPS,
        header,
        stop("Tanja", "15 Sep 2025", "18 Sep 2025", "3"),
        '"Réveillon","","30 Dec 2025","2 Jan 2026","","","","","","","","",""',
        stop("Minuit", "30 Dec 2025", "2 Jan 2026", "3"),
      ].join("\n"),
    );
    expect(r.trips.map((t) => [t.title, t.nights, t.stops.length])).toEqual([
      ["Nord → Sud", 11, 1],
      ["Réveillon", 3, 1],
    ]);
  });
});

describe("noms", () => {
  it("rapproche accents et apostrophes, et trouve les lieux qu'une note nomme", () => {
    expect(normName("M’Tiq")).toBe(normName("M'tiq"));
    expect(normName("Cabo Azúl")).toBe("cabo azul");
    expect(normName("Токио")).toBe("токио");
    const known = [{ name: "Cabo Azul" }, { name: "M'tiq" }, { name: "Titwan" }, { name: "Rome" }];
    expect(mentionsIn("On loge à Cabo Azúl, avec une journée à M’Tiq puis Titwan", known, ["Titwan"]).map((p) => p.name)).toEqual([
      "Cabo Azul",
      "M'tiq",
    ]);
    expect(mentionsIn('=HYPERLINK("http://example.test")', known)).toEqual([]);
  });
});
