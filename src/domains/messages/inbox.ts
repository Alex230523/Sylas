import type { SlackWaiting } from "../mail/slack";

export const CHANNELS = [
  "Slack",
  "WhatsApp",
  "Messenger",
  "Instagram",
  "LinkedIn",
  "Teams",
  "Telegram",
  "iMessage",
  "SMS",
  "Discord",
] as const;
export type Channel = (typeof CHANNELS)[number];
export type Conversation = {
  key: string;
  sourceId: string;
  channel: Channel;
  kind: "dm" | "mention";
  sender: string;
  place: string;
  excerpt: string;
  messages: number;
  received: number;
  link: string;
  taskId: string | null;
  personId: string | null;
  contextId: string | null;
  due: string | null;
  showIdentity: boolean;
  revision: number;
  person?: string;
  context?: string;
  age?: string;
};

export function fromSlack(row: SlackWaiting): Conversation {
  return {
    key: "slack/" + row.id,
    sourceId: row.id,
    channel: "Slack",
    kind: row.kind,
    sender: row.author,
    place: row.place,
    excerpt: row.excerpt,
    messages: row.messages,
    received: row.receivedAt.getTime(),
    link: row.permalink,
    taskId: row.taskId,
    personId: row.personId ?? null,
    contextId: row.contextId ?? null,
    due: row.due ?? null,
    showIdentity: row.showIdentity ?? false,
    revision: row.revision ?? 0,
  };
}

export type Filter = {
  personId?: string;
  contextId?: string;
  deadline?: boolean;
  term: string;
  kind: "all" | Conversation["kind"];
  task: "all" | "linked" | "open";
  channel: "all" | Channel;
};
export const initialFilter: Filter = { term: "", kind: "all", task: "all", channel: "all" };
function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
export function conversations(rows: readonly Conversation[], filter: Filter) {
  const words = normalize(filter.term).trim().split(/\s+/);
  return rows
    .filter((row) => {
      if (filter.channel !== "all" && row.channel !== filter.channel) return false;
      if (filter.task !== "all" && Boolean(row.taskId) !== (filter.task === "linked")) return false;
      if (filter.kind !== "all" && row.kind !== filter.kind) return false;
      if (filter.personId && row.personId !== filter.personId) return false;
      if (filter.contextId && row.contextId !== filter.contextId) return false;
      const search = normalize([row.person, row.context, row.sender, row.channel, row.place, row.excerpt].join(" "));
      return words.every((word) => search.includes(word));
    })
    .sort(
      (a, b) =>
        (filter.deadline ? (a.due ?? "9999-12-32").localeCompare(b.due ?? "9999-12-32") : 0) ||
        b.received - a.received ||
        a.key.localeCompare(b.key, "fr"),
    );
}
