import { describe, expect, it } from "vitest";
import { initiallyExpanded, maskCodes } from "@/domains/mail/conversations";
import { conversationTime, instantPatch, type ConversationRowView } from "@/components/mail/conversation-list";
import { snoozeChoices, snoozeLabel } from "@/domains/mail/snooze";

/** Communication V7, étape 05A : règles pures de la liste et du fil des Mails. */
describe("maskCodes", () => {
  it("masque un code dans un mail de connexion ou de vérification", () => {
    expect(maskCodes("Votre code est 482913.")).toBe("Votre code est ••••••.");
    expect(maskCodes("Utilisez 4829 13 pour continuer", "Code de vérification")).toBe("Utilisez •••••• pour continuer");
  });
  it("laisse les nombres d'un mail ordinaire", () => {
    expect(maskCodes("Facture 2026-0412 de 1250 euros")).toBe("Facture 2026-0412 de 1250 euros");
  });
});

describe("initiallyExpanded", () => {
  const thread = [
    { itemId: "a", isRead: true },
    { itemId: "b", isRead: false },
    { itemId: "c", isRead: true },
  ];
  it("déplie les non-lus, ou le plus récent si tout est lu", () => {
    expect([...initiallyExpanded(thread)]).toEqual(["b"]);
    expect([...initiallyExpanded(thread.map((m) => ({ ...m, isRead: true })))]).toEqual(["c"]);
  });
  it("déplie en priorité la cible d'un lien direct", () => {
    expect([...initiallyExpanded(thread, "a")]).toEqual(["a", "b"]);
    expect([...initiallyExpanded(thread, "inconnu")]).toEqual(["b"]);
  });
});

describe("conversationTime", () => {
  it("l'heure pour aujourd'hui (Bruxelles), la date sinon", () => {
    expect(conversationTime(new Date("2026-12-21T08:05:00Z"), "2026-12-21")).toBe("09:05");
    expect(conversationTime(new Date("2026-12-19T08:05:00Z"), "2026-12-21")).toMatch(/19 déc/);
  });
});

describe("snoozeChoices (mise en attente, heure de Bruxelles)", () => {
  // Lundi 21 décembre 2026, 10 h à Bruxelles (UTC+1).
  const monday = new Date("2026-12-21T09:00:00Z");
  it("ce soir 18 h, demain 8 h, samedi 9 h, lundi suivant 8 h", () => {
    const choices = snoozeChoices(monday).map((c) => [c.id, c.at.toISOString()]);
    expect(choices).toEqual([
      ["soir", "2026-12-21T17:00:00.000Z"],
      ["demain", "2026-12-22T07:00:00.000Z"],
      ["week-end", "2026-12-26T08:00:00.000Z"],
      ["semaine", "2026-12-28T07:00:00.000Z"],
    ]);
    expect(snoozeLabel(choices.length ? snoozeChoices(monday)[2]!.at : monday)).toBe("samedi 26 décembre à 09:00");
  });
  it("un choix passé n'est pas proposé ; le samedi, « Ce week-end » vise le suivant", () => {
    const saturdayEvening = new Date("2026-12-26T19:00:00Z");
    const choices = snoozeChoices(saturdayEvening);
    expect(choices.map((c) => c.id)).toEqual(["demain", "week-end", "semaine"]);
    expect(choices.find((c) => c.id === "week-end")!.at.toISOString()).toBe("2027-01-02T08:00:00.000Z");
  });
});

describe("instantPatch : ce qu'un geste montre tout de suite", () => {
  const row = { mailId: "m3", unread: 2, unreadIds: ["m2", "m3"], starred: false, starredIds: [] } as unknown as ConversationRowView;

  it("lu, non lu, important : la ligne change comme le serveur la rendra", () => {
    expect(instantPatch(row, "read", true)).toEqual({ unread: 0, unreadIds: [] });
    expect(instantPatch({ ...row, unread: 0, unreadIds: [] }, "unread", true)).toEqual({ unread: 1, unreadIds: ["m3"] });
    expect(instantPatch(row, "star", true)).toEqual({ starred: true, starredIds: ["m3"] });
    expect(instantPatch({ ...row, starred: true, starredIds: ["m1"] }, "unstar", true)).toEqual({ starred: false, starredIds: [] });
  });

  it("corbeille, spam, restaurer : la ligne quitte la vue ; archiver seulement dans la boîte", () => {
    for (const action of ["trash", "spam", "restore", "unspam"] as const) expect(instantPatch(row, action, false)).toEqual({ gone: true });
    expect(instantPatch(row, "archive", true)).toEqual({ gone: true });
    expect(instantPatch(row, "archive", false)).toBeNull();
  });
});
