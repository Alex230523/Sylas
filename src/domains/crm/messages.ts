import { z } from "zod";
import { AppError } from "../../lib/errors";
import type { Pool } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { daysBetween, localDate } from "../../lib/time";
import { AiCallError, AiUnavailableError, callClaude, type AiDeps } from "../../ai/gateway";
import { responseText } from "../../ai/claude";
import { MESSAGE_SYSTEM, messageUserContent } from "../../ai/prompts/crm-message";
import { nextBirthday, RELATIONSHIP_KINDS } from "./format";
import { getPerson } from "./people";

/**
 * « Proposer un message » sur la fiche d'une personne (règle « Relances
 * CRM ») : Claude propose un texte court pour un anniversaire ou pour
 * reprendre contact ; Alex le copie et l'envoie lui-même. Rien n'est gardé ni
 * envoyé par SYLAS. Seuls le prénom, la relation (d'après les étiquettes), le
 * contexte et l'ancienneté du dernier échange partent chez Claude.
 */
export const messageRequestSchema = z.object({
  occasion: z.enum(["birthday", "keep_in_touch"]),
  instruction: z.string().trim().max(300).nullish(),
});

export async function suggestMessage(
  pool: Pool,
  deps: AiDeps,
  personId: string,
  input: z.input<typeof messageRequestSchema>,
  actor: Actor,
  now = new Date(),
): Promise<{ text: string }> {
  const data = messageRequestSchema.parse(input);
  const person = await getPerson(pool, personId);
  if (!person) throw new AppError("NOT_FOUND");
  const today = localDate(now);
  const relationship = (Object.keys(RELATIONSHIP_KINDS) as (keyof typeof RELATIONSHIP_KINDS)[]).find((k) => person.tags.includes(k));
  const birthday = person.birthday ? nextBirthday(person.birthday, today) : null;
  const call = callClaude(pool, deps, {
    purpose: "message",
    system: MESSAGE_SYSTEM,
    messages: [
      {
        role: "user",
        content: messageUserContent({
          firstName: (person.givenName ?? person.displayName.split(" ")[0] ?? person.displayName).slice(0, 80),
          relationship: relationship ? RELATIONSHIP_KINDS[relationship] : null,
          context: person.contextLabel,
          occasion: data.occasion,
          age: data.occasion === "birthday" && birthday && birthday.inDays <= 1 ? birthday.age : null,
          daysSinceLastExchange: person.lastInteractionAt ? daysBetween(localDate(person.lastInteractionAt), today) : null,
          instruction: data.instruction ?? null,
        }),
      },
    ],
    maxTokens: 400,
    actor,
    itemId: personId,
  });
  const result = await call.catch((error: unknown) => {
    // Pas de clé, plafond atteint, réponse inutilisable : un message lisible pour Alex.
    if (error instanceof AiUnavailableError) throw new AppError("UNAVAILABLE", error.message);
    if (error instanceof AiCallError) throw new AppError("UNAVAILABLE", "Claude n'a pas pu proposer de message : réessaie");
    throw error;
  });
  const text = responseText(result.response).trim().slice(0, 1000);
  if (!text) throw new AppError("UNAVAILABLE", "Claude n'a pas proposé de texte");
  return { text };
}
