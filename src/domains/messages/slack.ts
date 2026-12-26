export type SlackMessageLite = { ts: string; user: string | null; bot: boolean; text: string };

/** Texte lisible d'un message Slack : liens et mentions simplifiés, une ligne, 280 caractères. */
export function slackExcerpt(text: string, names: ReadonlyMap<string, string> = new Map()): string {
  return text
    .replace(/<@([A-Z0-9]+)(?:\|([^>]+))?>/g, (_m, id: string, name: string | undefined) => `@${name ?? names.get(id) ?? "quelqu'un"}`)
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, "#$1")
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2")
    .replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/<!(here|channel|everyone)>/g, "@$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}

/**
 * Dans une conversation privée (messages du plus récent au plus ancien), ce
 * qui est arrivé après la dernière réponse d'Alex. Les robots ne comptent pas :
 * un rappel automatique n'attend pas de réponse.
 */
export function pendingInConversation(messages: readonly SlackMessageLite[], me: string): SlackMessageLite[] {
  const pending: SlackMessageLite[] = [];
  for (const m of messages) {
    if (m.user === me) break;
    if (!m.bot && m.user) pending.push(m);
  }
  return pending;
}

/** Les personnes nommées dans un message, par leur identifiant Slack. */
export const mentionedUsers = (text: string): string[] => [...new Set([...text.matchAll(/<@([A-Z0-9]+)/g)].map((m) => m[1]!))];

/** Texte complet d'un message Slack, lisible : liens et mentions simplifiés, retours à la ligne gardés, rien de coupé. */
export function slackText(text: string, names: ReadonlyMap<string, string> = new Map()): string {
  return text
    .replace(/<@([A-Z0-9]+)(?:\|([^>]+))?>/g, (_m, id: string, name: string | undefined) => `@${name ?? names.get(id) ?? "quelqu'un"}`)
    .replace(/<!(?:subteam|date)\^[^|>]*\|([^>]+)>/g, "$1")
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, "#$1")
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)")
    .replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/<!(here|channel|everyone)>/g, "@$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
}

/** Une mention est répondue si Alex a écrit après elle, dans son fil ou dans le canal. */
export function mentionAnswered(mention: { ts: string }, later: readonly SlackMessageLite[], me: string): boolean {
  return later.some((m) => m.user === me && Number(m.ts) > Number(mention.ts));
}

/** Les canaux de ce passage : chacun son tour, sans rien retenir d'un passage à l'autre. */
export function channelTurn<T extends { id: string }>(channels: readonly T[], now: Date, perPass: number, everyMinutes: number): T[] {
  const sorted = [...channels].sort((a, b) => a.id.localeCompare(b.id));
  if (sorted.length <= perPass) return sorted;
  const start = (Math.floor(now.getTime() / 60_000 / everyMinutes) * perPass) % sorted.length;
  return Array.from({ length: perPass }, (_, i) => sorted[(start + i) % sorted.length]!);
}

/** Lien vers un message dans Slack (adresse de l'espace donnée par Slack, en https). */
export function slackPermalink(teamUrl: string, channelId: string, ts: string): string {
  const base = teamUrl.endsWith("/") ? teamUrl : `${teamUrl}/`;
  return `${base}archives/${channelId}/p${ts.replace(".", "")}`;
}
