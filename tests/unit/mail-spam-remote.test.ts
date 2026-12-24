import { describe, expect, it } from "vitest";
import { gmailRemote } from "@/connectors/gmail";
import type { GmailApi } from "@/connectors/google/gmail-api";
import type { GraphApi } from "@/connectors/microsoft/graph-api";
import { outlookRemote } from "@/connectors/outlook";

describe("Spam chez le fournisseur (V7 11A) : un déplacement réversible, jamais une suppression", () => {
  it("Gmail : le libellé SPAM remplace INBOX, et l'inverse", async () => {
    const calls: unknown[] = [];
    const remote = gmailRemote({ modify: async (id: string, change: unknown) => (calls.push([id, change]), true) } as unknown as GmailApi);
    await remote.setSpam("m1", true);
    await remote.setSpam("m1", false);
    expect(calls).toEqual([
      ["m1", { add: ["SPAM"], remove: ["INBOX"] }],
      ["m1", { add: ["INBOX"], remove: ["SPAM"] }],
    ]);
  });

  it("Outlook : vers « Courrier indésirable », et retour dans la boîte de réception", async () => {
    const calls: unknown[] = [];
    const remote = outlookRemote({ move: async (id: string, to: string) => (calls.push([id, to]), true) } as unknown as GraphApi);
    await remote.setSpam("m2", true);
    await remote.setSpam("m2", false);
    expect(calls).toEqual([
      ["m2", "junkemail"],
      ["m2", "inbox"],
    ]);
  });
});
