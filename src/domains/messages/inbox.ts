import type { SlackWaiting } from "../mail/slack";
import { destination } from "./share-format";
import type { ThreadSummary } from "./threads";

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
  kind: "dm" | "mention" | "group";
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

/**
 * Une conversation durable (Communication V7) : une seule ligne, quel que soit le nombre de messages.
 * En mode privé, ni extrait ni auteur : seulement le fait qu'elle existe.
 */
export function fromThread(thread: ThreadSummary): Conversation {
  const last = thread.last;
  const excerpt = thread.privateMode
    ? "Conversation privée"
    : !last
      ? ""
      : `${last.direction === "out" ? "Vous : " : thread.kind !== "direct" && last.author ? `${last.author.split(" ")[0]} : ` : ""}${
          last.text || (last.media ? "Pièce jointe" : "")
        }`;
  return {
    key: "thread/" + thread.id,
    sourceId: "thread:" + thread.id,
    channel: thread.platform,
    kind: thread.kind === "direct" ? "dm" : "group",
    sender: thread.title ?? (thread.kind === "direct" ? "Conversation" : "Groupe"),
    place: thread.kind === "direct" ? (thread.source === "beeper" ? "Beeper" : thread.platform) : "Groupe",
    excerpt: excerpt.replace(/\s+/g, " ").slice(0, 280),
    messages: thread.entries,
    received: (thread.lastMessageAt ?? new Date(0)).getTime(),
    link: thread.platform === "Slack" ? "https://slack.com/" : destination[thread.platform],
    taskId: null,
    personId: thread.personId,
    contextId: thread.contextId,
    due: thread.due,
    showIdentity: false,
    revision: thread.revision,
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
