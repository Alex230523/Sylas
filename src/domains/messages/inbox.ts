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
  /** Photo de la personne reliée (conversation directe seulement). */
  photo?: string;
  /** Groupe : quelques personnes qui y ont écrit récemment, pour sa mosaïque (16B). Pas la liste des membres. */
  members?: string[];
  /** Les photos de ces personnes, par nom, quand une seule fiche porte ce nom et qu'elle a une photo. */
  memberPhotos?: Record<string, string>;
  context?: string;
  /** Projets secondaires de la conversation, et leurs noms pour l'écran (15A). */
  otherProjects?: string[];
  otherContexts?: string[];
  age?: string;
  /** Conversation durable (MSG2) : son identifiant, ses non-lus, son étoile, son épinglage, ses catégories. */
  threadId?: string;
  /** Le compte qui l'a reçue, et son nom si la plateforme en a plusieurs (15B). */
  accountId?: string;
  account?: string;
  unread?: number;
  favorite?: boolean;
  pinned?: boolean;
  archived?: boolean;
  muted?: boolean;
  translate?: boolean;
  categories?: string[];
  /** Le dernier message vient d'Alex : rien n'attend sa réponse. */
  lastFromMe?: boolean;
  /** Pour une mention : son message dans son canal (18A). */
  inChannel?: { threadId: string; entryId: string | null } | null;
  /** Un échange Slack relevé comme sans réponse, sur la ligne de sa conversation (16A). */
  waiting?: boolean;
  privateMode?: boolean;
  readSortKey?: string | null;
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
    inChannel: row.inChannel ?? null,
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
    sender: thread.title ?? { direct: "Conversation", group: "Groupe", channel: "Canal" }[thread.kind],
    place:
      thread.kind === "direct" ? (thread.source === "beeper" ? "Beeper" : thread.platform) : thread.kind === "channel" ? "Canal" : "Groupe",
    excerpt: excerpt.replace(/\s+/g, " ").slice(0, 280),
    messages: thread.entries,
    received: (thread.lastMessageAt ?? new Date(0)).getTime(),
    link: thread.platform === "Slack" ? "https://slack.com/" : destination[thread.platform],
    taskId: null,
    personId: thread.personId,
    contextId: thread.contextId,
    otherProjects: thread.otherProjects,
    due: thread.due,
    showIdentity: false,
    revision: thread.revision,
    threadId: thread.id,
    accountId: thread.accountId,
    unread: thread.unread,
    favorite: thread.favorite,
    pinned: thread.pinned,
    archived: thread.archived,
    muted: thread.muted,
    translate: thread.translate,
    categories: thread.categories,
    lastFromMe: thread.last?.direction === "out",
    privateMode: thread.privateMode,
    readSortKey: thread.readSortKey,
  };
}

/** La conversation sert ce projet, à titre principal ou secondaire. */
const servesProject = (row: Conversation, id: string) => row.contextId === id || (row.otherProjects ?? []).includes(id);

/** Les vues du menu de Messages (MSG5). « Conversations » montre tout ; les autres restreignent. */
export const MESSAGE_VIEWS = [
  "tous",
  "non-lus",
  "a-repondre",
  "mentions",
  "groupes",
  "favoris",
  "sans-classement",
  "sourdine",
  "archivees",
] as const;
export type MessageView = (typeof MESSAGE_VIEWS)[number];
export const MESSAGE_VIEW_LABELS: Record<MessageView, string> = {
  tous: "Conversations",
  "non-lus": "Non lus",
  "a-repondre": "À répondre",
  mentions: "Mentions",
  groupes: "Groupes",
  favoris: "Favoris",
  "sans-classement": "Sans classement",
  sourdine: "En sourdine",
  archivees: "Archivées",
};

export type NavFilter = { view: MessageView; platform?: string; projectId?: string; categoryId?: string };

/**
 * Ce que le menu retient (MSG5) : une vue, puis une plateforme, un projet ou une catégorie. Une conversation
 * classée dans plusieurs catégories n'est comptée qu'une fois. Pur : la page et les tests l'appellent.
 */
export function inView(row: Conversation, filter: NavFilter): boolean {
  // Une conversation archivée n'est que dans sa vue, et ne compte dans aucune autre.
  if (Boolean(row.archived) !== (filter.view === "archivees")) return false;
  // Une conversation en sourdine aussi (1er janvier 2027) : lisible sous « En sourdine », comptée nulle part ailleurs.
  if (!row.archived && Boolean(row.muted) !== (filter.view === "sourdine")) return false;
  if (filter.platform && row.channel !== filter.platform) return false;
  if (filter.projectId && !servesProject(row, filter.projectId)) return false;
  if (filter.categoryId && !(row.categories ?? []).includes(filter.categoryId)) return false;
  switch (filter.view) {
    case "non-lus":
      return (row.unread ?? 0) > 0;
    case "a-repondre":
      // Slack ne garde que ce qui attend une réponse ; un fil attend quand le dernier message n'est pas d'Alex.
      return row.channel === "Slack" ? !row.threadId || Boolean(row.waiting) : row.threadId ? !row.lastFromMe : Boolean(row.due);
    case "mentions":
      return row.kind === "mention";
    case "groupes":
      return row.kind === "group";
    case "favoris":
      return Boolean(row.favorite);
    case "sans-classement":
      return !row.contextId && !(row.categories ?? []).length;
    default:
      return true;
  }
}

/** Compteurs du menu : non-lus par plateforme et par vue, chaque conversation comptée une fois. */
export function navCounts(rows: readonly Conversation[]) {
  const unreadBy = (pick: (r: Conversation) => boolean) => rows.filter((r) => pick(r) && (r.unread ?? 0) > 0).length;
  return {
    views: Object.fromEntries(MESSAGE_VIEWS.map((v) => [v, unreadBy((r) => inView(r, { view: v }))])) as Record<MessageView, number>,
    platforms: Object.fromEntries(CHANNELS.map((c) => [c, unreadBy((r) => !r.archived && !r.muted && r.channel === c)])) as Record<
      Channel,
      number
    >,
  };
}

/**
 * Les familles de filtres de la liste (MSG5, étape 16B) : plusieurs valeurs cochées dans une famille s'ajoutent (WhatsApp
 * ou Slack), les familles se combinent (et Tigerstorm). Une famille vide ne filtre rien.
 */
export const FILTER_FAMILIES = ["channels", "kinds", "projects", "categories", "persons", "accounts"] as const;
export type FilterFamily = (typeof FILTER_FAMILIES)[number];
export type Filter = Record<FilterFamily, readonly string[]> & {
  deadline?: boolean;
  term: string;
  task: "all" | "linked" | "open";
};
export const initialFilter: Filter = {
  term: "",
  task: "all",
  channels: [],
  kinds: [],
  projects: [],
  categories: [],
  persons: [],
  accounts: [],
};
/** Les valeurs d'une conversation dans une famille ; un projet secondaire compte comme le principal. */
export function valuesIn(row: Conversation, family: FilterFamily): readonly string[] {
  const one = (value: string | null | undefined) => (value ? [value] : []);
  switch (family) {
    case "channels":
      return [row.channel];
    case "kinds":
      return [row.kind];
    case "projects":
      return [...one(row.contextId), ...(row.otherProjects ?? [])];
    case "categories":
      return row.categories ?? [];
    case "persons":
      return one(row.personId);
    case "accounts":
      return one(row.accountId);
  }
}
export const matches = (row: Conversation, filter: Filter, families: readonly FilterFamily[] = FILTER_FAMILIES) =>
  families.every((family) => !filter[family].length || valuesIn(row, family).some((v) => filter[family].includes(v)));

/** Cocher ou décocher une valeur, sans toucher aux autres. */
export const toggled = (filter: Filter, family: FilterFamily, value: string): Filter => ({
  ...filter,
  [family]: filter[family].includes(value) ? filter[family].filter((v) => v !== value) : [...filter[family], value],
});

/** Un choix gardé par le navigateur : seulement des valeurs encore proposées, jamais le texte cherché. */
export function restoredFilter(saved: unknown, offered: Record<FilterFamily, readonly string[]>): Filter {
  if (typeof saved !== "object" || !saved) return initialFilter;
  const from = saved as Record<string, unknown>;
  const next = { ...initialFilter, task: from.task === "linked" || from.task === "open" ? from.task : "all" } as Filter;
  for (const family of FILTER_FAMILIES) {
    const values = from[family];
    if (Array.isArray(values)) next[family] = offered[family].filter((v) => values.includes(v));
  }
  return next;
}
function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
export function conversations(rows: readonly Conversation[], filter: Filter) {
  const words = normalize(filter.term).trim().split(/\s+/);
  return rows
    .filter((row) => {
      if (filter.task !== "all" && Boolean(row.taskId) !== (filter.task === "linked")) return false;
      if (!matches(row, filter)) return false;
      // Personnes, groupes, plateformes, projets, catégories et texte autorisé (jamais celui d'un fil privé).
      const search = normalize(
        [
          row.person,
          row.context,
          row.sender,
          row.channel,
          row.place,
          row.excerpt,
          ...(row.otherContexts ?? []),
          ...(row.categories ?? []),
        ].join(" "),
      );
      return words.every((word) => search.includes(word));
    })
    .sort(
      (a, b) =>
        // Les épinglées en tête de liste (MSG5), puis l'ordre choisi.
        Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
        (filter.deadline ? (a.due ?? "9999-12-32").localeCompare(b.due ?? "9999-12-32") : 0) ||
        b.received - a.received ||
        a.key.localeCompare(b.key, "fr"),
    );
}
