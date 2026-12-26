import { createBergamotTranslator } from "@/connectors/translation/bergamot";
import type { Translator } from "@/domains/messages/translations";
import { translationService } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { isModuleEnabled } from "@/lib/modules/settings";
import { assertSameOrigin } from "./http";
import { getPool } from "./runtime";
import { requireOwnerApi } from "./session";

/** Le traducteur local, pour une demande d'Alex : rien n'est modifié, mais le texte part dans le corps de la requête. */
export async function requireTranslator(request: Request): Promise<Translator> {
  assertSameOrigin(request);
  await requireOwnerApi(request);
  if (!(await isModuleEnabled(getPool(), "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé.");
  const service = translationService();
  if (!service) throw new AppError("CONFLICT", "Le traducteur local n'est pas installé.");
  return createBergamotTranslator(service);
}
