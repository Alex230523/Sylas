import { createBergamotTranslator } from "@/connectors/translation/bergamot";
import type { Translator } from "@/domains/messages/translations";
import { translationService } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { isModuleEnabled } from "@/lib/modules/settings";
import { getPool } from "./runtime";

/** Le traducteur local de Messages, ou la raison de son absence. La session se vérifie dans chaque route. */
export async function messageTranslator(): Promise<Translator> {
  if (!(await isModuleEnabled(getPool(), "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé.");
  const service = translationService();
  if (!service) throw new AppError("CONFLICT", "Le traducteur local n'est pas installé.");
  return createBergamotTranslator(service);
}
