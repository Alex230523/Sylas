import { describe, expect, it } from "vitest";
import { memoInputSchema, noteTitleFrom } from "@/domains/notes/memo";
import { parseQuickAdd } from "@/domains/tasks/quick-add";

describe("Rappels et Notes d'Apple (lot 20)", () => {
  it("titre une note partagée par sa première ligne, et reste un mémo par défaut", () => {
    expect(noteTitleFrom("\n  Courses du week-end\n- pain")).toBe("Courses du week-end");
    expect(noteTitleFrom("x".repeat(200))).toHaveLength(120);
    expect(memoInputSchema.parse({ texte: "Mémo" }).nature).toBe("memo");
  });

  it("comprend l'échéance qu'envoie le Raccourci des Rappels (jj/mm/aaaa hh:mm)", () => {
    const parsed = parseQuickAdd("Rappeler le garage 18/12/2027 09:30", { today: "2027-12-01" });
    expect(parsed).toMatchObject({ title: "Rappeler le garage", dueOn: "2027-12-18", dueTime: "09:30" });
  });
});
