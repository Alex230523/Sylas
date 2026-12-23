import { z } from "zod";
import { directLinks } from "@/domains/crm/network";
import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/contacts/reseau/liens?personne=… — les liens directs d'une personne (développer la vue Relationnelle). */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get("personne"));
    if (!id.success) throw new AppError("INVALID_INPUT", "Personne inconnue.");
    const links = await directLinks(getPool(), id.data);
    if (!links) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    return json(links);
  } catch (error) {
    return failure(error);
  }
}
