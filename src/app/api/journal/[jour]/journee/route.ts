import { AppError } from "@/lib/errors";
import { isLocalDate } from "@/lib/time";
import { captureDay } from "@/domains/journal/entries";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/journal/:jour/journee — « Mettre à jour la journée » : SYLAS photographie à nouveau ce jour-là. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ jour: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { jour } = await params;
    if (!isLocalDate(jour)) throw new AppError("NOT_FOUND", "jour invalide");
    return json({ id: await captureDay(getPool(), getKeyring(), jour, "owner") });
  } catch (error) {
    return failure(error);
  }
}
