import { describe, it, expect } from "vitest";
import { linkInput } from "@/domains/messages/links";
const data = {
  id: "dm:D0LEA",
  personId: "6c987234-0325-4c93-a143-361e581f105a",
  contextId: "tigerstorm",
  due: "2027-01-01",
  showIdentity: true,
  revision: 0,
};
describe("Liens Slack", () => {
  it("autorise un nom sur demande pour un privé lié", () => {
    expect(linkInput.parse(data)).toEqual(data);
  });
  it("refuse un nom sans contact ou sur une mention", () => {
    expect(linkInput.safeParse({ ...data, personId: null }).success).toBe(false);
    expect(linkInput.safeParse({ ...data, id: "mention:C01:123.9" }).success).toBe(false);
  });
  it("rejette les dates impossibles et les versions invalides", () => {
    for (const patch of [{ due: "0008-12-01" }, { due: "2026-02-29" }, { revision: -1 }, { contextId: "truc?" }, { extra: true }])
      expect(linkInput.safeParse({ ...data, ...patch }).success).toBe(false);
  });
});
