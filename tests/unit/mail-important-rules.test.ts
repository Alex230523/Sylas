import { describe, expect, it } from "vitest";
import { importantReasons, type ImportantFacts } from "@/domains/mail/important-rules";

const today = "2026-12-24";
const person = { personId: "p1", label: "Trésorier · Club fictif" };
const base: ImportantFacts = { urgency: 2, type: "info", needsReply: false, answered: false, dueOn: null, person: null };
const kinds = (f: Partial<ImportantFacts>, dismissed: string[] = []) =>
  importantReasons({ ...base, ...f }, new Set(dismissed), today).map((r) => r.kind);

describe("Suggérer « Important » (V7 M5)", () => {
  it("être connu ne suffit pas, demander quelque chose non plus : il faut les deux, ou l'urgence, ou une échéance proche", () => {
    expect(kinds({ person })).toEqual([]);
    expect(kinds({ needsReply: true, type: "action" })).toEqual([]);
    expect(kinds({ person, needsReply: true })).toEqual(["reply", "person"]);
    expect(kinds({ urgency: 4 })).toEqual(["urgent"]);
    expect(kinds({ dueOn: "2026-12-27" })).toEqual(["due"]);
    expect(kinds({ dueOn: "2026-12-28" })).toEqual([]);
    expect(kinds({ dueOn: "2027-01-05", person })).toEqual(["due", "person"]);
    expect(kinds({ dueOn: "2026-10-01" })).toEqual([]);
  });

  it("une newsletter n'est jamais suggérée ; une réponse déjà envoyée ne compte plus", () => {
    expect(kinds({ type: "newsletter", urgency: 4, dueOn: today, person })).toEqual([]);
    expect(kinds({ person, needsReply: true, type: "action", answered: true })).toEqual([]);
  });

  it("un motif refusé ne revient pas ; une autre échéance peut faire une nouvelle suggestion", () => {
    const refused = ["reply", "person:p1", "due:2026-12-25"];
    expect(kinds({ person, needsReply: true, dueOn: "2026-12-25" }, refused)).toEqual([]);
    expect(kinds({ person, needsReply: true, dueOn: "2026-12-26" }, refused)).toEqual(["due"]);
    expect(kinds({ person, needsReply: true, urgency: 4 }, refused)).toEqual(["urgent"]);
  });
});
