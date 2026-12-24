import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/medical/import { text, mapping, apply } — vérifier (`apply: false`) ou importer un fichier de mesures
 * (connexion récente). Action `health.import.run`. Le texte du fichier n'est gardé nulle part ; la réponse ne
 * porte que des nombres. 1,5 Mo au plus (un CSV de 1 Mo et sa correspondance).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "health.import.run", (body) => body, { maxBytes: 1_500_000 }));
  } catch (error) {
    return failure(error);
  }
}
