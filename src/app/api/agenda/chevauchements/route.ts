import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST   /api/agenda/chevauchements — « Garder les deux cette fois » pour une paire d'occurrences
 *        ({ first, second } : leurs clés) — `calendar.overlap.accept`
 * DELETE /api/agenda/chevauchements?paire=… — réactive l'alerte de cette paire — `calendar.overlap.reactivate`
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ pair: await ownerAction(request, "calendar.overlap.accept") });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const pair = new URL(request.url).searchParams.get("paire");
    await ownerAction(request, "calendar.overlap.reactivate", () => ({ pair }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
