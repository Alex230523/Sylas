import { describe, expect, it } from "vitest";
import { pointsOf, type PointEntry } from "@/domains/engagements/points";

/** Communication V7, étape 17A (MSG6) : demandes, changements, décisions et dates d'une suite de messages. Phrases fictives. */
// Un mercredi, à 10 h.
const start = Date.parse("2026-03-04T09:00:00Z");
type Line = [who: string, text: string, extra?: Partial<PointEntry>];
const thread = (...lines: Line[]): PointEntry[] =>
  lines.map(([who, text, extra], i) => ({
    id: `m${i}`,
    author: who === "moi" ? null : who,
    mine: who === "moi",
    at: new Date(start + i * 600_000),
    text,
    ...extra,
  }));
const group = (...lines: Line[]) => pointsOf(thread(...lines), { group: true });
const direct = (...lines: Line[]) => pointsOf(thread(...lines), { group: false });

describe("l'exemple du cahier", () => {
  const salle: Line[] = [
    ["Lou Fictive", "On propose 10 h pour la salle."],
    ["Noa Fictif", "Plutôt 11 h, elle est prise avant."],
    ["Lou Fictive", "Ok pour moi."],
    ["Noa Fictif", "Alex, tu confirmes avant vendredi ?"],
  ];

  it("dit que l'heure est passée de 10 h à 11 h, et ce qui est demandé, avec les messages d'origine", () => {
    const p = group(...salle);
    expect(p.changes).toHaveLength(1);
    expect(p.changes[0]).toMatchObject({ summary: "L'heure est passée de 10 h à 11 h.", entryId: "m1", fromEntryId: "m0" });
    expect(p.demands).toEqual([
      expect.objectContaining({ entryId: "m3", to: "toi", state: "attend", date: "2026-03-06", author: "Noa Fictif" }),
    ]);
    // La date de la demande ne se répète pas dans les dates.
    expect(p.dates).toEqual([]);
  });

  it("une réponse citée la règle ; un simple message dans le groupe reste à vérifier", () => {
    expect(group(...salle, ["moi", "C'est bon pour moi", { replyTo: "m3" }]).demands[0]!.state).toBe("repondu");
    expect(group(...salle, ["moi", "Merci à tous"]).demands[0]!.state).toBe("a-verifier");
  });

  it("un vendredi écrit un vendredi reste en toutes lettres", () => {
    const at = new Date("2026-03-06T09:00:00Z");
    const p = pointsOf([{ id: "x", author: "Noa", mine: false, at, text: "Tu confirmes avant vendredi ?" }], { group: false });
    expect(p.demands[0]).toMatchObject({ date: null, vague: "vendredi" });
  });
});

describe("demandes", () => {
  it("à quelqu'un d'autre : jamais pour Alex", () => {
    const p = group(
      ["Lou Fictive", "Noa, tu apportes les ballons ?"],
      ["Noa Fictif", "Oui, et toi Lou ?"],
      ["Lou Fictive", "Julie, tu peux fermer la salle ?"],
      ["Lou Fictive", "@Noa tu réponds au club ?"],
    );
    expect(p.demands).toEqual([]);
  });

  it("à tout le groupe, à Alex par son nom, ou en réponse à son message", () => {
    const p = group(
      ["moi", "J'ai réservé le terrain."],
      ["Lou Fictive", "Qui vient samedi ?"],
      ["Noa Fictif", "Bonjour, tu as la facture ?", { replyTo: "m0" }],
      ["Noa Fictif", "Merci de me renvoyer la liste Alex"],
    );
    expect(p.demands.map((d) => [d.text, d.to])).toEqual([
      ["Qui vient samedi ?", "groupe"],
      ["Bonjour, tu as la facture ?", "toi"],
      ["Merci de me renvoyer la liste Alex", "toi"],
    ]);
  });

  it("sans point d'interrogation, mais pas les politesses ni une affirmation", () => {
    expect(direct(["Sam", "Peux-tu me rappeler demain"], ["Sam", "N'oublie pas les clés."], ["Sam", "Dis-moi quoi."]).demands).toHaveLength(
      3,
    );
    expect(direct(["Sam", "Salut, ça va ?"], ["Sam", "Tu vas bien ?"], ["Sam", "Je confirme pour samedi."]).demands).toEqual([]);
  });

  it("répétée, elle compte une fois ; en direct, une réponse tardive la règle", () => {
    const twice: Line[] = [
      ["Sam", "Tu as reçu le devis ?"],
      ["Sam", "Tu as reçu le devis ?"],
    ];
    expect(direct(...twice).demands.map((d) => [d.entryId, d.state])).toEqual([["m1", "attend"]]);
    expect(direct(...twice, ["moi", "Oui, merci."]).demands[0]!.state).toBe("repondu");
  });
});

describe("changements", () => {
  const said = (...lines: Line[]) => group(...lines).changes.map((c) => c.summary);

  it("plusieurs corrections : de la première à la dernière ; revenue au départ, rien n'a changé", () => {
    const steps: Line[] = [
      ["Lou", "Rendez-vous au gymnase à 10 h."],
      ["Noa", "Finalement 11 h au gymnase."],
      ["Lou", "Correction : 11 h 30."],
    ];
    expect(said(...steps)).toEqual(["L'heure est passée de 10 h à 11 h 30."]);
    expect(said(...steps, ["Noa", "Finalement 10 h."])).toEqual([]);
  });

  it("deux sujets ne se mélangent pas", () => {
    expect(said(["Lou", "Le train part à 14 h."], ["Noa", "La réunion est déplacée à 16 h."])).toEqual(["Nouvelle heure : 16 h."]);
  });

  it("l'ancienne valeur dite dans la phrase, un lieu, un jour, une annulation, une proposition", () => {
    expect(said(["Lou", "Le match est avancé à 13 h au lieu de 15 h."])).toEqual(["L'heure est passée de 15 h à 13 h."]);
    expect(said(["Lou", "Match à la salle Omega."], ["Noa", "Le match change : salle Delta."])).toEqual([
      "Le lieu a changé : « Salle Delta » au lieu de « Salle Omega ».",
    ]);
    expect(said(["Lou", "L'entraînement est reporté à samedi."])).toEqual(["Nouvelle date : samedi 7 mars."]);
    expect(said(["Lou", "L'entraînement de demain est annulé."])).toEqual(["Une annulation est annoncée."]);
    expect(said(["Lou", "On se voit à 10 h pour le budget."], ["Noa", "Budget plutôt à 14 h, ça te va ?"])).toEqual([
      "14 h est proposé au lieu de 10 h.",
    ]);
    expect(said(["Lou", "C'est annulé ?"])).toEqual([]);
  });

  it("ce qui précède la période sert à comprendre, sans être montré", () => {
    const p = group(["Lou", "On propose 10 h pour la salle, tu viens Alex ?", { context: true }], ["Noa", "Plutôt 11 h."]);
    expect(p.changes[0]!.summary).toBe("L'heure est passée de 10 h à 11 h.");
    expect(p.demands).toEqual([]);
  });
});

describe("décisions et dates", () => {
  it("une décision confirmée, une date à venir ; ni une date passée, ni un message d'Alex", () => {
    const p = group(
      ["Lou", "C'est décidé : on prend les maillots bleus."],
      ["Noa", "Le tournoi est le 21/03."],
      ["Noa", "Les inscriptions se terminent bientôt."],
      ["moi", "Je pars le 25/03."],
    );
    expect(p.decisions.map((d) => d.entryId)).toEqual(["m0"]);
    expect(p.dates.map((d) => [d.entryId, d.date, d.vague])).toEqual([
      ["m1", "2026-03-21", null],
      ["m2", null, "bientot"],
    ]);
  });

  it("une décision qu'Alex a écartée ne revient pas", () => {
    const entries = thread(["Lou", "C'est décidé : on prend les maillots bleus."]);
    expect(pointsOf(entries, { group: true, marks: new Map([["m0", null]]) }).decisions).toEqual([]);
  });
});
