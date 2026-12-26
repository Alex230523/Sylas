import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBergamotTranslator } from "@/connectors/translation/bergamot";
import { detectLanguage } from "@/domains/messages/language";
import { missingFrom, splitText, translateAll, TRANSLATION_PAIRS } from "@/domains/messages/translate-text";
import { translationService } from "@/lib/env";
// @ts-expect-error — module JavaScript de l'image du traducteur, sans types.
import { MODELES, SENS } from "../../deploy/traduction/modeles.mjs";

describe("langue d'un message", () => {
  it("reconnaît les quatre langues sur des messages ordinaires", () => {
    const cases: [string, string][] = [
      ["Hoi Alex, kan je zaterdag om 10u30 aan de sporthal zijn?", "nl"],
      ["Ge moet u geen zorgen maken, 't komt wel goed.", "nl"],
      ["Hey Alex, are you free on Saturday at 10:30?", "en"],
      ["I'm running late, start without me.", "en"],
      ["Kannst du am Samstag um 10:30 Uhr in der Halle sein?", "de"],
      ["Das Training fällt morgen aus.", "de"],
      ["J'arrive dans dix minutes.", "fr"],
      ["Tu viens samedi au tournoi ?", "fr"],
      ["C’est noté, à demain", "fr"],
    ];
    for (const [text, language] of cases) expect(detectLanguage(text), text).toBe(language);
  });
  it("ne devine pas : trop court, partagé, ou sans mots", () => {
    for (const text of ["Ok top 👍", "", "https://the.example.test/is/not", "Merci hé, tot sebiet!", "Alex", "12/11"])
      expect(detectLanguage(text), text).toBeNull();
  });
});

describe("traduire sans perdre les faits", () => {
  it("garde les lignes, les retraits et les liens seuls ; ne donne au moteur que des phrases", () => {
    const s = splitText("Hoi,\n\n- eerste punt\nhttps://a.example.test/x\n👍");
    expect(s.parts).toEqual(["Hoi,", "- eerste punt"]);
    expect(s.join(["Salut,", "- premier point"])).toBe("Salut,\n\n- premier point\nhttps://a.example.test/x\n👍");
  });
  it("remet les montants dans l'écriture de la langue d'arrivée, sans toucher au reste", async () => {
    const one = async (from: "en" | "nl" | "fr", to: "en" | "nl" | "fr", text: string, engine: string) =>
      (await translateAll(async () => [engine], [text], from, to))[0]!;
    expect(await one("en", "fr", "The invoice is €1,250.50.", "La facture est de 1,250,50 €.")).toEqual({
      text: "La facture est de 1\u00a0250,50 €.",
      missing: [],
    });
    expect((await one("fr", "nl", "La facture de 1 250,50 €", "De factuur van 1 250,50 €")).text).toBe("De factuur van 1.250,50 €");
    // « 1.250 » en anglais n'est pas mille deux cent cinquante : laissé tel quel.
    expect((await one("en", "fr", "It weighs 1.250 kg", "Il pèse 1,250 kg")).text).toBe("Il pèse 1,250 kg");
  });
  it("dit ce qui manque : heure, lien, nom ; accepte 3 pm et 15 h", () => {
    expect(missingFrom("De training is om 19u30, vraag het aan Thomas.", "L'entraînement est à 19 h.", "nl")).toEqual([
      { kind: "nombre", value: "30" },
      { kind: "nom", value: "Thomas" },
    ]);
    expect(missingFrom("See https://a.example.test/x now", "Voir https://a.example.test/ x", "en")).toEqual([
      { kind: "lien", value: "https://a.example.test/x" },
    ]);
    expect(missingFrom("Come at 3 pm on Saturday", "Viens à 15 h samedi", "en")).toEqual([]);
    expect(missingFrom("Viens à 15:30", "Come at 3:30 pm", "fr")).toEqual([]);
    expect(missingFrom("Come at 3 am", "Viens à 15 h", "en")).toHaveLength(1);
    // Deux fois le même nombre : une seule restitution ne suffit pas.
    expect(missingFrom("2 broden en 2 taarten", "2 pains et des tartes", "nl")).toEqual([{ kind: "nombre", value: "2" }]);
    // Les noms communs allemands ont une majuscule : on n'en conclut rien.
    expect(missingFrom("Wir brauchen die Halle", "Il nous faut la salle", "de")).toEqual([]);
  });
});

describe("adresse du traducteur", () => {
  it("n'accepte que cette machine", () => {
    expect(translationService({})).toBeUndefined();
    expect(translationService({ SYLAS_TRANSLATION_URL: "http://traduction:8080/" })).toEqual({ url: "http://traduction:8080" });
    for (const url of [
      "https://api.example.test",
      "http://api.example.test",
      "http://192.0.2.1:80",
      "http://3221225985",
      "http://u:p@traduction",
      "traduction",
    ])
      expect(() => translationService({ SYLAS_TRANSLATION_URL: url }), url).toThrow(/SYLAS_TRANSLATION_URL/);
  });
});

describe("le serveur du traducteur, avec un moteur inventé", () => {
  let server: ChildProcess;
  let url = "";
  let log = "";
  beforeAll(async () => {
    server = spawn(process.execPath, ["deploy/traduction/serveur.mjs"], {
      env: {
        ...process.env,
        PORT: "0",
        HOTE: "127.0.0.1",
        TRADUCTION_MOTEUR: "tests/support/traducteur-fictif.mjs",
        TRADUCTION_DELAI_MS: "3000",
      },
    });
    server.stdout!.on("data", (d) => (log += d));
    server.stderr!.on("data", (d) => (log += d));
    await once(server.stdout!, "data");
    url = `http://127.0.0.1:${/\((\d+)\)/.exec(log)![1]}`;
  });
  afterAll(() => server.kill());

  it("traduit dans l'ordre, change de langue, et remplace un moteur mort", async () => {
    const translator = createBergamotTranslator({ url });
    const [a, b] = await Promise.all([
      translator.translate({ from: "nl", to: "fr", texts: ["Sebiet!", "x"] }),
      translator.translate({ from: "fr", to: "nl", texts: ["y"] }),
    ]);
    expect(a).toEqual(["À tout de suite !", "[nl-fr] x"]);
    expect(b).toEqual(["[fr-nl] y"]);
    await expect(translator.translate({ from: "nl", to: "fr", texts: ["MEURS"] })).rejects.toMatchObject({ reason: "reponse" });
    expect(await translator.translate({ from: "nl", to: "fr", texts: ["x"] })).toEqual(["[nl-fr] x"]);
    await expect(translator.translate({ from: "nl", to: "fr", texts: ["DORS"] })).rejects.toMatchObject({ reason: "reponse" });
    expect(await translator.translate({ from: "nl", to: "fr", texts: ["x"] })).toEqual(["[nl-fr] x"]);
  });
  it("refuse une demande inconnue et n'écrit aucun texte dans son journal", async () => {
    const post = (body: string) => fetch(`${url}/traduire`, { method: "POST", body });
    for (const body of [
      "",
      "null",
      '{"de":"nl","vers":"es","textes":["x"]}',
      '{"de":"nl","vers":"fr","textes":[]}',
      '{"de":"__proto__","vers":"","textes":["x"]}',
    ])
      expect((await post(body)).status, body).toBe(400);
    expect((await fetch(`${url}/autre`)).status).toBe(404);
    expect(log).toMatch(/^Traducteur prêt \(\d+\)\.\n$/);
  });
  it("propose les mêmes sens que SYLAS, chacun avec des modèles à l'empreinte connue", () => {
    expect(Object.keys(SENS)).toEqual([...TRANSLATION_PAIRS]);
    for (const names of Object.values(SENS as Record<string, string[]>)) for (const name of names) expect(MODELES).toHaveProperty(name);
    for (const m of Object.values(MODELES as Record<string, Record<string, string>>))
      for (const kind of ["model", "lex", "vocab"]) expect(m[kind]).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("client du traducteur", () => {
  it("dit une raison pour chaque panne, et refuse une réponse vide ou incomplète", async () => {
    let answer: [number, string] = [200, ""];
    const fake = createServer((_, r) => r.writeHead(answer[0]).end(answer[1])).listen(0, "127.0.0.1");
    await once(fake, "listening");
    const url = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
    const ask = () => createBergamotTranslator({ url }).translate({ from: "nl", to: "fr", texts: ["een", "twee"] });
    for (const [status, body, reason] of [
      [503, "{}", "occupe"],
      [500, "{}", "reponse"],
      [200, "pas du JSON", "reponse"],
      [200, '{"textes":["un"]}', "reponse"],
      [200, '{"textes":["un"," "]}', "reponse"],
    ] as const) {
      answer = [status, body];
      await expect(ask(), body).rejects.toMatchObject({ reason });
    }
    fake.close();
    fake.closeAllConnections();
    await expect(ask()).rejects.toMatchObject({ reason: "injoignable" });
  });
});
