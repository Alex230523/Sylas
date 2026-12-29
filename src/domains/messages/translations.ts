import { z } from "zod";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { SEND_TEXT_MAX } from "./compose";
import { detectLanguage, LANGUAGES, type Language } from "./language";
import { translateAll, TRANSLATE_MAX, type Missing } from "./translate-text";
import { parseEntry } from "./plain-text";

/**
 * Traduction des messages (V7 MSG9, étape 17D, ADR 0067), par le traducteur local et lui seul : aucun texte ne sort de la
 * machine, aucune IA n'est appelée. Rien n'est enregistré : une traduction vit dans l'écran qui l'a demandée, donc un
 * message modifié, supprimé ou exclu ne laisse pas de copie derrière lui. Seul le choix « Traduire ce fil » est gardé.
 *
 * Une traduction n'apparaît que dans la conversation ouverte : ni dans la liste, ni dans une notification, ni dans la
 * recherche, ni dans un résumé.
 */
export type Translator = { translate(input: { from: Language; to: Language; texts: string[] }): Promise<string[]> };

/** Le traducteur local ne répond pas, ou pas comme il faut. */
export class TranslatorError extends Error {
  constructor(readonly reason: "injoignable" | "delai" | "occupe" | "reponse") {
    super(`traducteur local : ${reason}`);
    this.name = "TranslatorError";
  }
}
const SAID: Record<TranslatorError["reason"], string> = {
  injoignable: "Le traducteur local ne répond pas : vérifie qu'il est démarré.",
  delai: "La traduction a pris trop de temps : réessaie.",
  occupe: "Le traducteur est occupé : réessaie dans un instant.",
  reponse: "Le traducteur n'a pas réussi à traduire ce texte.",
};
async function ask<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof TranslatorError) throw new AppError("UNAVAILABLE", SAID[error.reason]);
    throw error;
  }
}

const foreign = z.enum(["nl", "en", "de"]);
export type ForeignLanguage = z.infer<typeof foreign>;

export const translateEntriesInput = z.strictObject({
  threadId: z.uuid(),
  entryIds: z.array(z.uuid()).min(1).max(10),
  /** La langue choisie par Alex quand SYLAS ne l'a pas reconnue. */
  from: foreign.optional(),
});
export type EntryTranslation = { id: string } & (
  { status: "traduit"; from: ForeignLanguage; text: string; missing: Missing[] } | { status: "francais" | "inconnue" | "trop-long" }
);

type Row = { id: string; content_encrypted: string };
const textOf = (keys: Keyring, row: Row) =>
  (parseEntry(decryptField(keys, row.content_encrypted, `message_entries/${row.id}`)) as { text: string }).text;

export async function translateEntries(
  db: Queryable,
  keys: Keyring,
  translator: Translator,
  input: z.input<typeof translateEntriesInput>,
): Promise<EntryTranslation[]> {
  const data = translateEntriesInput.parse(input);
  const { rows } = await db.query<Row>(
    `SELECT e.id, e.content_encrypted FROM message_entries e JOIN message_threads t ON t.id = e.thread_id
      WHERE t.id = $1 AND t.excluded_at IS NULL AND e.id = ANY($2::uuid[]) AND e.deleted_at IS NULL`,
    [data.threadId, data.entryIds],
  );
  if (!rows.length) throw new AppError("NOT_FOUND", "Message introuvable.");
  const out: EntryTranslation[] = [];
  const groups = new Map<ForeignLanguage, { id: string; text: string }[]>();
  for (const row of rows) {
    const text = textOf(keys, row);
    const from = data.from ?? detectLanguage(text);
    if (from === "fr") out.push({ id: row.id, status: "francais" });
    else if (!from || !text.trim()) out.push({ id: row.id, status: "inconnue" });
    else if (text.length > TRANSLATE_MAX) out.push({ id: row.id, status: "trop-long" });
    else groups.set(from, [...(groups.get(from) ?? []), { id: row.id, text }]);
  }
  for (const [from, entries] of groups) {
    const done = await ask(() =>
      translateAll(
        (texts) => translator.translate({ from, to: "fr", texts }),
        entries.map((e) => e.text),
        from,
        "fr",
      ),
    );
    entries.forEach((e, i) => out.push({ id: e.id, status: "traduit", from, ...done[i]! }));
  }
  return out;
}

export const translateReplyInput = z.strictObject({
  conversationKey: z.string().regex(/^(thread|slack|shared)\/[A-Za-z0-9:._-]{1,120}$/),
  text: z.string().trim().min(1).max(SEND_TEXT_MAX),
  to: foreign.optional(),
});
export type ReplyTranslation = { to: ForeignLanguage; text: string; missing: Missing[]; back: string };

/** La langue étrangère la plus écrite par les autres dans la conversation, sur ses trente derniers messages. */
async function theirLanguage(db: Queryable, keys: Keyring, conversationKey: string): Promise<ForeignLanguage> {
  const threadId = z.uuid().safeParse(conversationKey.replace(/^thread\//, ""));
  if (!threadId.success) return "nl";
  const { rows } = await db.query<Row>(
    `SELECT e.id, e.content_encrypted FROM message_entries e JOIN message_threads t ON t.id = e.thread_id
      WHERE t.id = $1 AND t.excluded_at IS NULL AND e.direction = 'in' AND e.deleted_at IS NULL
      ORDER BY e.sort_key DESC, e.id DESC LIMIT 30`,
    [threadId.data],
  );
  const count = new Map<Language, number>();
  for (const row of rows) {
    const language = detectLanguage(textOf(keys, row));
    if (language) count.set(language, (count.get(language) ?? 0) + 1);
  }
  // Sans indice, le néerlandais : l'autre langue de tous les jours en Belgique. Alex peut en choisir une autre.
  return (LANGUAGES.filter((l) => l !== "fr" && count.has(l)).sort((a, b) => count.get(b)! - count.get(a)!)[0] ?? "nl") as ForeignLanguage;
}

/**
 * La réponse d'Alex dans l'autre langue, et ce que cette version redonne en français : il peut juger une langue qu'il
 * n'écrit pas. Rien n'est envoyé ni mis dans le brouillon ici.
 */
export async function translateReply(
  db: Queryable,
  keys: Keyring,
  translator: Translator,
  input: z.input<typeof translateReplyInput>,
): Promise<ReplyTranslation> {
  const data = translateReplyInput.parse(input);
  const to = data.to ?? (await theirLanguage(db, keys, data.conversationKey));
  return ask(async () => {
    const [there] = await translateAll((texts) => translator.translate({ from: "fr", to, texts }), [data.text], "fr", to);
    const [back] = await translateAll((texts) => translator.translate({ from: to, to: "fr", texts }), [there!.text], to, "fr");
    return { to, text: there!.text, missing: there!.missing, back: back!.text };
  });
}

export const TRY_SENTENCE = "De training begint zaterdag om 10u30.";
/** Une phrase inventée, pour vérifier l'installation depuis Réglages. */
export async function tryTranslator(translator: Translator): Promise<{ original: string; text: string; ms: number }> {
  const start = Date.now();
  const [text] = await ask(() => translator.translate({ from: "nl", to: "fr", texts: [TRY_SENTENCE] }));
  return { original: TRY_SENTENCE, text: text!, ms: Date.now() - start };
}
