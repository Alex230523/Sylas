import { expect, it } from "vitest";
import { entrySortKey } from "@/domains/messages/threads";

/** Mêmes cas que `test_sort_key_like_sylas` (mac/messages/test_releve.py) : la relève marque lu « jusqu'à » cette clé. */
it("la clé d'ordre d'un message est celle que recalcule la relève du Mac", () => {
  const key = (sortKey?: string) => entrySortKey({ id: "id-1", timestamp: "2026-12-24T10:00:00Z", sortKey });
  expect(key("9")).toBe("9".padStart(40, "0"));
  expect(key("10")).toBe("10".padStart(40, "0"));
  expect(key("12.5")).toBe(`${"12".padStart(20, "0")}.500000000`);
  expect(key("abc")).toBe("kabc");
  expect(key()).toBe("t2026-12-24T10:00:00.000Z#id-1");
});
