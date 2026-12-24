import { z } from "zod";
import type { Pool } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../../ai/gateway";
import { aiReservedEur, aiSpentEur, effectiveAiCapEur, fixedCostsEur, readBudgetSettings, usdToEur } from "../../ai/budget";
import { estimateTokens, worstCaseCostUsd, PURPOSES } from "../../ai/models";
import { PROVIDERS, plan } from "../../ai/policy";
import { loadPriceGrid } from "../../ai/prices";
import { loadProviders, loadRoute } from "../../ai/routing";
import { resolveApiKey } from "../../ai/settings";
import {
  REWRITE_JSON_SCHEMA,
  REWRITE_OPS,
  SYNONYM_CONTEXT_CHARS,
  SYNONYM_JSON_SCHEMA,
  SYNONYM_SYSTEM,
  TONES,
  WRITING_MAX_CHARS,
  WRITING_SYSTEM,
  rewriteInstruction,
  rewriteResultSchema,
  rewriteUserContent,
  synonymResultSchema,
  synonymUserContent,
} from "../../ai/prompts/writing";
import { wordDiff, type DiffPart } from "./diff";
import { LANGUAGES } from "./language";
import { activeStyle } from "./style";
import { plainProposal, protectedChanges, sensitiveReason } from "./protect";

/**
 * Ce que l'assistant de rédaction demande à une IA (Communication V7, M10) : des synonymes pour un mot, ou la
 * réécriture d'un passage (corriger, reformuler, raccourcir, clarifier, changer le ton, traduire, développer,
 * mettre en liste ou en paragraphes).
 *
 * Tout passe par la passerelle de SYLAS (fournisseur de la route, plafond du mois, masquage, journal sans
 * contenu). Seul le passage choisi part, et seulement après qu'Alex a vu la destination (`assistStatus`) et
 * donné son accord (`consent: true`, refusé sinon). Un passage qui semble contenir une donnée privée ou de santé
 * ne part pas. Rien n'est gardé : la réponse revient à l'écran, qui montre l'avant et l'après.
 */
export type AssistKind = "synonymes" | "redaction";

export type AssistStatus = {
  available: boolean;
  /** Pourquoi l'IA n'est pas disponible : la saisie et les corrections locales, elles, restent là. */
  reason: "no_key" | "budget" | "policy" | null;
  message: string | null;
  destination: { provider: string; model: string; local: boolean } | null;
  /** Le coût maximal d'une demande de cette taille, en euros TTC (0 pour un modèle local). */
  maxCostEur: number;
};

const maxTokensFor = (chars: number) => Math.min(8_000, Math.ceil(chars / 2) + 600);

export const statusQuerySchema = z.object({
  kind: z.enum(["synonymes", "redaction"]),
  chars: z.coerce.number().int().min(0).max(WRITING_MAX_CHARS).default(0),
});

export async function assistStatus(pool: Pool, deps: AiDeps, input: z.input<typeof statusQuerySchema>): Promise<AssistStatus> {
  const { kind, chars } = statusQuerySchema.parse(input);
  const env = deps.env ?? process.env;
  const { targets, refused } = plan(kind, await loadRoute(pool, kind), await loadProviders(pool, env));
  const target = targets[0];
  if (!target)
    return {
      available: false,
      reason: "policy",
      message: `Aucun fournisseur d'IA n'est permis pour l'assistant (${refused.map((r) => r.reason).join(" ; ") || "Réglages › IA"}).`,
      destination: null,
      maxCostEur: 0,
    };
  const definition = PROVIDERS[target.provider];
  const destination = { provider: definition.label, model: target.model, local: definition.local };
  if (definition.local) return { available: true, reason: null, message: null, destination, maxCostEur: 0 };
  if (!(await resolveApiKey(pool, deps.keyring, env)))
    return { available: false, reason: "no_key", message: "Clé de Claude absente (Réglages › IA).", destination, maxCostEur: 0 };
  const settings = await readBudgetSettings(pool);
  const worst = worstCaseCostUsd(
    target.model,
    // Même estimation que `estimateTokens` (environ 3 caractères par jeton), sans fabriquer de texte de cette longueur.
    estimateTokens(WRITING_SYSTEM) + Math.ceil(chars / 3),
    maxTokensFor(chars),
    await loadPriceGrid(pool),
  );
  const maxCostEur = Math.max(0.01, Math.ceil(usdToEur(worst, settings) * 100) / 100);
  const left = effectiveAiCapEur(settings, await fixedCostsEur(pool)) - (await aiSpentEur(pool)) - (await aiReservedEur(pool));
  if (left < usdToEur(worst, settings))
    return {
      available: false,
      reason: "budget",
      message: "Plafond du mois atteint pour l'IA (Réglages › Budget).",
      destination,
      maxCostEur,
    };
  return { available: true, reason: null, message: null, destination, maxCostEur };
}

const languageSchema = z.enum(LANGUAGES);

export const synonymsInputSchema = z.object({
  word: z.string().trim().min(1).max(80),
  sentence: z.string().max(SYNONYM_CONTEXT_CHARS * 4),
  consent: z.literal(true, { error: "Accord requis avant d'envoyer le passage" }),
});

export const rewriteInputSchema = z.object({
  op: z.enum(REWRITE_OPS),
  text: z.string().min(1).max(WRITING_MAX_CHARS),
  language: languageSchema,
  tone: z.enum(TONES).optional(),
  target: languageSchema.optional(),
  /** « Mon style » : le profil à appliquer. */
  styleId: z.uuid().optional(),
  consent: z.literal(true, { error: "Accord requis avant d'envoyer le passage" }),
});

function refuseSensitive(text: string) {
  const reason = sensitiveReason(text);
  if (reason) throw new AppError("INVALID_INPUT", reason);
}

const readable = (error: unknown): never => {
  if (error instanceof AiUnavailableError) throw new AppError("UNAVAILABLE", error.message);
  if (error instanceof AiCallError) throw new AppError("UNAVAILABLE", "L'IA n'a pas pu répondre : réessaie, ou continue sans elle.");
  throw error;
};

/** La phrase qui entoure le mot, bornée : le contexte nécessaire aux synonymes, et rien de plus. */
function around(sentence: string, word: string): string {
  const at = sentence.indexOf(word);
  if (at < 0 || sentence.length <= SYNONYM_CONTEXT_CHARS) return sentence.slice(0, SYNONYM_CONTEXT_CHARS);
  const from = Math.max(0, at - Math.floor((SYNONYM_CONTEXT_CHARS - word.length) / 2));
  return sentence.slice(from, from + SYNONYM_CONTEXT_CHARS);
}

export async function suggestSynonyms(
  pool: Pool,
  deps: AiDeps,
  input: z.input<typeof synonymsInputSchema>,
  actor: Actor,
): Promise<{ synonyms: string[]; note: string }> {
  const data = synonymsInputSchema.parse(input);
  const sentence = around(data.sentence, data.word);
  refuseSensitive(`${sentence} ${data.word}`);
  const { value } = await callClaudeJson(
    pool,
    deps,
    {
      purpose: "synonymes",
      system: SYNONYM_SYSTEM,
      messages: [{ role: "user", content: synonymUserContent(data.word, sentence) }],
      jsonSchema: SYNONYM_JSON_SCHEMA,
      maxTokens: 400,
      actor,
    },
    (raw) => synonymResultSchema.parse(raw),
  ).catch(readable);
  const seen = new Set([data.word.toLowerCase()]);
  const synonyms = value.synonyms.filter((s) => !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase())).slice(0, 8);
  return { synonyms, note: value.note.trim() };
}

export type RewriteResult = { text: string; note: string; warnings: string[]; diff: DiffPart[]; model: string };

export async function rewritePassage(
  pool: Pool,
  deps: AiDeps,
  input: z.input<typeof rewriteInputSchema>,
  actor: Actor,
): Promise<RewriteResult> {
  const data = rewriteInputSchema.parse(input);
  refuseSensitive(data.text);
  if (data.op === "style" && !data.styleId) throw new AppError("INVALID_INPUT", "Choisis un profil de style.");
  const style = data.op === "style" ? await activeStyle(pool, data.styleId!) : undefined;
  const instruction = rewriteInstruction(data.op, {
    style,
    tone: data.tone,
    target: data.target,
    language: data.language,
  });
  const { value, response } = await callClaudeJson(
    pool,
    deps,
    {
      purpose: "redaction",
      system: WRITING_SYSTEM,
      messages: [{ role: "user", content: rewriteUserContent(instruction, data.text) }],
      jsonSchema: REWRITE_JSON_SCHEMA,
      maxTokens: maxTokensFor(data.text.length),
      actor,
    },
    (raw) => rewriteResultSchema.parse(raw),
  ).catch(readable);
  const text = plainProposal(value.text);
  if (!text.trim()) throw new AppError("UNAVAILABLE", "L'IA n'a rien proposé : réessaie.");
  const warnings = protectedChanges(data.text, text).filter((w) => data.op !== "translate" || !/tutoiement|vouvoiement|^nom /.test(w));
  return { text, note: value.note.trim(), warnings, diff: wordDiff(data.text, text), model: response.model ?? PURPOSES.redaction.model };
}
