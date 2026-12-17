import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { listContexts } from "../../lib/contexts/contexts";
import { localDate, localTime } from "../../lib/time";
import { responseText, toolUses, type ApiMessage, type ContentBlock, type ToolResultBlock } from "../../ai/claude";
import { AiCallError, AiUnavailableError, callClaude, type AiDeps } from "../../ai/gateway";
import { ASSISTANT_TOOLS, assistantSystemPrompt } from "../../ai/prompts/assistant";
import { listProposals, type Proposal } from "./proposals";
import { executeTool } from "./tools";
import type { WeatherDeps } from "./weather";

/**
 * Conversations avec l'assistant SYLAS (ADR 0019) : le chat de /assistant et
 * « Dis Siri, SYLAS ». Claude Sonnet répond en s'aidant des outils de lecture
 * et ne peut que PROPOSER des actions (tools.ts, proposals.ts).
 *
 * Les messages sont gardés tels que l'API les a rendus (blocs de réflexion
 * compris, qu'il faut renvoyer à l'identique). Un tour n'est enregistré
 * qu'une fois la réponse obtenue : une panne de l'IA ne laisse pas de
 * question orpheline dans l'historique.
 */
export type Conversation = { id: string; title: string; channel: "web" | "siri"; tainted: boolean; createdAt: Date; updatedAt: Date };

export type DisplayMessage = { id: string; role: "user" | "assistant"; text: string; toolsUsed: string[]; createdAt: Date };

type ConversationRow = { id: string; title: string; channel: "web" | "siri"; tainted_at: Date | null; created_at: Date; updated_at: Date };

const toConversation = (r: ConversationRow): Conversation => ({
  id: r.id,
  title: r.title,
  channel: r.channel,
  tainted: r.tainted_at !== null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Au plus 8 appels à Claude par question (lectures en chaîne), puis SYLAS s'arrête. */
const MAX_STEPS = 8;
/** Historique envoyé : les 40 derniers messages au plus, coupés sur une question d'Alex. */
const MAX_HISTORY = 40;
/** Une question à Siri dans les 10 minutes poursuit la conversation précédente. */
const SIRI_FOLLOW_UP_MINUTES = 10;

export async function createConversation(db: Queryable, channel: "web" | "siri" = "web"): Promise<Conversation> {
  const row = (
    await db.query<ConversationRow>(
      `INSERT INTO assistant_conversations (channel) VALUES ($1) RETURNING id, title, channel, tainted_at, created_at, updated_at`,
      [channel],
    )
  ).rows[0]!;
  return toConversation(row);
}

export async function listConversations(db: Queryable, limit = 30): Promise<Conversation[]> {
  const rows = await db.query<ConversationRow>(
    `SELECT id, title, channel, tainted_at, created_at, updated_at FROM assistant_conversations
      WHERE archived_at IS NULL ORDER BY updated_at DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 100)],
  );
  return rows.rows.map(toConversation);
}

export async function getConversation(
  db: Queryable,
  id: string,
): Promise<{ conversation: Conversation; messages: DisplayMessage[]; proposals: Proposal[] } | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (
    await db.query<ConversationRow>(
      `SELECT id, title, channel, tainted_at, created_at, updated_at FROM assistant_conversations WHERE id = $1 AND archived_at IS NULL`,
      [id],
    )
  ).rows[0];
  if (!row) return null;
  const messages = await db.query<{ id: string; role: "user" | "assistant"; display_text: string; tools_used: string[]; created_at: Date }>(
    `SELECT id::text, role, display_text, tools_used, created_at FROM assistant_messages
      WHERE conversation_id = $1 AND (display_text <> '' OR cardinality(tools_used) > 0) ORDER BY assistant_messages.id`,
    [id],
  );
  return {
    conversation: toConversation(row),
    messages: messages.rows.map((m) => ({
      id: m.id,
      role: m.role,
      text: m.display_text,
      toolsUsed: m.tools_used,
      createdAt: m.created_at,
    })),
    proposals: await listProposals(db, { conversationId: id, limit: 50 }),
  };
}

export async function archiveConversation(db: Queryable, id: string): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  const result = await db.query(`UPDATE assistant_conversations SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
  if (!result.rowCount) throw new AppError("NOT_FOUND");
}

/** Historique au format de l'API, coupé proprement (jamais entre un appel d'outil et son résultat). */
async function loadHistory(db: Queryable, conversationId: string): Promise<ApiMessage[]> {
  const rows = (
    await db.query<{ role: "user" | "assistant"; api_content: ContentBlock[]; display_text: string }>(
      `SELECT role, api_content, display_text FROM assistant_messages WHERE conversation_id = $1 ORDER BY assistant_messages.id`,
      [conversationId],
    )
  ).rows;
  let start = 0;
  if (rows.length > MAX_HISTORY) {
    start = rows.length - MAX_HISTORY;
    // Une question d'Alex (texte, pas un résultat d'outil) ouvre l'historique envoyé.
    while (start < rows.length && !(rows[start]!.role === "user" && rows[start]!.display_text !== "")) start++;
  }
  return rows.slice(start).map((r) => ({ role: r.role, content: r.api_content }));
}

export const messageInputSchema = z.object({ text: z.string().trim().min(1, "écris une question").max(4000) });

export type AssistantDeps = AiDeps & { weather?: WeatherDeps };

export type TurnResult = { conversationId: string; reply: string; proposals: Proposal[]; toolsUsed: string[]; tainted: boolean };

/** Titre d'une conversation : sa première question, coupée entre deux mots à 60 caractères. */
export function conversationTitle(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= 60) return flat;
  const cut = flat.slice(0, 59);
  return `${cut.replace(/\s+\S*$/, "") || cut}…`;
}

/** Une question d'Alex, la réponse de SYLAS (avec ses lectures et ses propositions). */
export async function sendMessage(
  pool: Pool,
  deps: AssistantDeps,
  conversationId: string,
  input: z.input<typeof messageInputSchema>,
  options: { signal?: AbortSignal } = {},
): Promise<TurnResult> {
  const { text } = messageInputSchema.parse(input);
  const found = await getConversation(pool, conversationId);
  if (!found) throw new AppError("NOT_FOUND");
  const { conversation } = found;
  const now = deps.now?.() ?? new Date();
  const contexts = (await listContexts(pool)).filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }));
  const weekday = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "Europe/Brussels" }).format(now);

  const history = await loadHistory(pool, conversationId);
  const turn: { role: "user" | "assistant"; content: ContentBlock[]; display: string; tools: string[] }[] = [
    { role: "user", content: [{ type: "text", text }], display: text, tools: [] },
  ];
  let tainted = conversation.tainted;
  const proposals: Proposal[] = [];
  const toolsUsed: string[] = [];
  let reply = "";

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const system = assistantSystemPrompt({
        today: localDate(now),
        weekday,
        time: localTime(now),
        contexts,
        channel: conversation.channel,
        tainted,
      });
      const result = await callClaude(pool, deps, {
        purpose: "assistant",
        system,
        messages: [...history, ...turn.map((m) => ({ role: m.role, content: m.content }))],
        tools: ASSISTANT_TOOLS,
        maxTokens: conversation.channel === "siri" ? 800 : 2000,
        actor: "ai",
        signal: options.signal,
      });
      const uses = toolUses(result.response);
      const said = responseText(result.response);
      turn.push({ role: "assistant", content: result.response.content, display: said, tools: uses.map((u) => u.name) });
      if (result.response.stop_reason !== "tool_use" || !uses.length) {
        reply = said;
        break;
      }
      const results: ToolResultBlock[] = [];
      for (const use of uses) {
        const outcome = await executeTool(use.name, use.input, {
          pool,
          conversationId,
          channel: conversation.channel,
          tainted,
          now,
          weather: deps.weather,
          keyring: deps.keyring,
        });
        toolsUsed.push(use.name);
        if (outcome.external) tainted = true;
        if (outcome.proposal) proposals.push(outcome.proposal);
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          content: outcome.content,
          ...(outcome.isError ? { is_error: true } : {}),
        });
      }
      turn.push({ role: "user", content: results, display: "", tools: [] });
    }
  } catch (error) {
    if (error instanceof AiUnavailableError) throw new AppError("UNAVAILABLE", error.message);
    if (error instanceof AiCallError) throw new AppError("UNAVAILABLE", `Claude n'a pas pu répondre : ${error.message}`);
    throw error;
  }
  if (!reply) {
    reply = turn.at(-1)?.role === "assistant" ? turn.at(-1)!.display : "";
    if (!reply) reply = "Je m'arrête là : cette question demande trop d'étapes. Peux-tu la découper ?";
    // L'historique doit finir par une réponse de SYLAS : on ajoute la nôtre si besoin.
    if (turn.at(-1)?.role === "user") turn.push({ role: "assistant", content: [{ type: "text", text: reply }], display: reply, tools: [] });
  }

  await withTransaction(pool, async (client) => {
    for (const message of turn) {
      await client.query(
        `INSERT INTO assistant_messages (conversation_id, role, api_content, display_text, tools_used) VALUES ($1, $2, $3, $4, $5)`,
        [conversationId, message.role, JSON.stringify(message.content), message.display.slice(0, 50_000), message.tools],
      );
    }
    await client.query(
      `UPDATE assistant_conversations SET updated_at = now(),
         title = CASE WHEN title = 'Conversation' THEN $2 ELSE title END,
         tainted_at = CASE WHEN $3 THEN coalesce(tainted_at, now()) ELSE tainted_at END
       WHERE id = $1`,
      [conversationId, conversationTitle(text), tainted],
    );
  });
  return { conversationId, reply, proposals, toolsUsed, tainted };
}

/**
 * « Dis Siri, SYLAS » : une question dans les 10 minutes poursuit la
 * conversation Siri précédente, sinon une nouvelle commence. Les propositions
 * attendent la validation d'Alex dans l'app (notification).
 */
export async function askFromSiri(pool: Pool, deps: AssistantDeps, input: z.input<typeof messageInputSchema>): Promise<TurnResult> {
  const recent = (
    await pool.query<{ id: string }>(
      `SELECT id FROM assistant_conversations WHERE channel = 'siri' AND archived_at IS NULL
         AND updated_at > now() - make_interval(mins => $1) ORDER BY updated_at DESC LIMIT 1`,
      [SIRI_FOLLOW_UP_MINUTES],
    )
  ).rows[0];
  const conversationId = recent?.id ?? (await createConversation(pool, "siri")).id;
  const result = await sendMessage(pool, deps, conversationId, input);
  // Siri lit la réponse : rappeler qu'une proposition attend, si Claude ne l'a pas dit.
  if (result.proposals.length && !/valid/i.test(result.reply)) {
    result.reply =
      `${result.reply} ${result.proposals.length > 1 ? "Les propositions attendent" : "La proposition attend"} ta validation dans SYLAS.`.trim();
  }
  return result;
}
