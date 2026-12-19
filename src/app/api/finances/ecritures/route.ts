import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/finances/ecritures — « Réessayer les échecs » (plan unique 22) : relance seulement les
 * catégories qui n'ont pas pu être écrites dans Actual. Action `finances.writes.retry_failed`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "finances.writes.retry_failed", () => ({})));
  } catch (error) {
    return failure(error);
  }
}
