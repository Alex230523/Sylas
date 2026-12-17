import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * POST /api/agents { name, client, modules, perMinute, perDay, validDays } —
 * crée un agent (action `agents.create`, connexion récente). Le jeton n'est
 * rendu qu'ici, une fois : seule son empreinte est gardée.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { agent, token } = await ownerAction(request, "agents.create");
    return json({ agent, token }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
