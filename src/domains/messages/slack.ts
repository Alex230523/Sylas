export type SlackMessageLite = { ts: string; user: string | null; bot: boolean; text: string };

/** Texte lisible d'un message Slack : liens et mentions simplifiés, une ligne, 280 caractères. */
export function slackExcerpt(text: string): string {
  return text
    .replace(/<@[A-Z0-9]+(?:\|([^>]+))?>/g, (_m, name: string | undefined) => `@${name ?? "quelqu'un"}`)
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

/** Texte complet d'un message Slack, lisible : liens et mentions simplifiés, retours à la ligne gardés, rien de coupé. */
export function slackText(text: string): string {
  return text
    .replace(/<@[A-Z0-9]+(?:\|([^>]+))?>/g, (_m, name: string | undefined) => `@${name ?? "quelqu'un"}`)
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

/** Lien vers un message dans Slack (adresse de l'espace donnée par Slack, en https). */
export function slackPermalink(teamUrl: string, channelId: string, ts: string): string {
  const base = teamUrl.endsWith("/") ? teamUrl : `${teamUrl}/`;
  return `${base}archives/${channelId}/p${ts.replace(".", "")}`;
}
