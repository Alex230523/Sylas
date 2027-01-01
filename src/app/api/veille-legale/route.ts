import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/veille-legale { year } — Alex note qu'il a fait lui-même le contrôle de janvier (ADR 0084).
 * Action `tasks.legal_review.record`, « à la main » : aucune notification, c'est lui qui vient de cliquer.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(
      await ownerAction(request, "tasks.legal_review.record", (body) => ({ year: (body as { year?: unknown }).year, byHand: true })),
    );
  } catch (error) {
    return failure(error);
  }
}
