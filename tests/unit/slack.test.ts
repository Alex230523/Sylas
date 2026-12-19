import { describe, expect, it } from "vitest";
import { mentionAnswered, pendingInConversation, slackExcerpt, slackPermalink } from "@/domains/messages/slack";

const msg = (ts: string, user: string | null, bot = false) => ({ ts, user, bot, text: "" });

describe("Slack (lot 20)", () => {
  it("compte ce qui est arrivé après la dernière réponse d'Alex, sans les robots", () => {
    const pending = pendingInConversation([msg("5", "U2"), msg("4", null, true), msg("3", "U2"), msg("2", "ME"), msg("1", "U2")], "ME");
    expect(pending.map((m) => m.ts)).toEqual(["5", "3"]);
    expect(pendingInConversation([msg("2", "ME"), msg("1", "U2")], "ME")).toEqual([]);
  });

  it("tient une mention pour répondue si Alex a écrit après elle", () => {
    expect(mentionAnswered({ ts: "100.5" }, [msg("100.5", "U2"), msg("101.0", "ME")], "ME")).toBe(true);
    expect(mentionAnswered({ ts: "100.5" }, [msg("99.0", "ME"), msg("100.5", "U2")], "ME")).toBe(false);
  });

  it("rend un message lisible et pointe vers Slack", () => {
    expect(slackExcerpt("<@U1|léa> regarde <https://ex.test/a|ce lien> &amp; <#C1|général>\n<!here>")).toBe(
      "@léa regarde ce lien & #général @here",
    );
    expect(slackExcerpt("x".repeat(400))).toHaveLength(280);
    expect(slackPermalink("https://e.slack.com", "D1", "1700000000.123456")).toBe("https://e.slack.com/archives/D1/p1700000000123456");
  });
});
