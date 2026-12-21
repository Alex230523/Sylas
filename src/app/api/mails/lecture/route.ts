import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/lecture — { mailIds, read, origin } : lu ou non lu, dans SYLAS puis chez le fournisseur
 * (`mail.read.set`). Le lecteur ne l'appelle qu'après avoir affiché le mail dans une vue visible.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.read.set"));
  } catch (error) {
    return failure(error);
  }
}
