import { AppError } from "@/lib/errors";
import { clearAdvice, refreshAdvice } from "@/domains/sport/ai-advice";
import { allowRequest } from "@/server/rate-limit";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/sport/conseil-ia — Alex demande un nouveau conseil à l'IA (ADR 0079). Les faits partent chez le
 * fournisseur réglé, seulement si la catégorie « Sport et forme » est cochée pour lui ; le conseil est gardé
 * chiffré. Rien n'est appliqué au plan.
 * DELETE — efface le conseil gardé.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    // Chaque demande coûte : six par heure suffisent largement à un usage normal.
    if (!allowRequest("sport:conseil-ia", 6, 3_600_000)) throw new AppError("RATE_LIMITED", "trop de conseils demandés en une heure");
    const stored = await refreshAdvice(getPool(), { keyring: getKeyring() }, "owner");
    return json({ ok: true, generatedAt: stored.generatedAt });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    await clearAdvice(getPool(), "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
