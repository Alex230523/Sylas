import { describe, expect, it } from "vitest";
import {
  channelTurn,
  mentionAnswered,
  mentionedUsers,
  pendingInConversation,
  slackExcerpt,
  slackPermalink,
  slackText,
} from "@/domains/messages/slack";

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

describe("canaux (V7, 18A)", () => {
  it("nomme les personnes et les équipes citées, sans jamais montrer un identifiant", () => {
    const text = "<@U0A> et <@U0B|bob>, avec <!subteam^S1|@bureau> le <!date^1767225600^{date}|1 janvier> ; <@U0C>";
    expect(mentionedUsers(text)).toEqual(["U0A", "U0B", "U0C"]);
    expect(slackText(text, new Map([["U0A", "Léa"]]))).toBe("@Léa et @bob, avec @bureau le 1 janvier ; @quelqu'un");
  });
  it("lit chaque canal à son tour, tous s'ils sont peu nombreux", () => {
    const channels = Array.from({ length: 7 }, (_, i) => ({ id: `C${i}` }));
    const at = (pass: number) => channelTurn(channels, new Date(pass * 600_000), 3, 10).map((c) => c.id);
    expect(channelTurn(channels.slice(0, 2), new Date(), 3, 10)).toHaveLength(2);
    expect(new Set([0, 1, 2].flatMap(at)).size).toBe(7);
    expect(at(0)).toHaveLength(3);
  });
});
