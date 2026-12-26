import { mediaFiles } from "@/domains/messages/medias";
import { voiceStates } from "@/domains/messages/transcripts";
import { threadEntries } from "@/domains/messages/threads";
import { transcriptionService } from "@/lib/env";
import { isModuleEnabled } from "@/lib/modules/settings";
import { AppError } from "@/lib/errors";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/messages/fils/:id/messages[?avant=<clé>:<id>] — une page de messages d'une conversation (MSG7), du plus
 * ancien au plus récent ; `avant` remonte sans trou ni doublon. Lire n'écrit rien : la lecture se marque à part.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const pool = getPool();
    if (!(await isModuleEnabled(pool, "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé.");
    const before = new URL(request.url).searchParams.get("avant");
    const match = before ? /^(.{1,120}):([0-9a-f-]{36})$/i.exec(before) : null;
    if (before && !match) throw new AppError("INVALID_INPUT", "Curseur invalide.");
    const page = await threadEntries(pool, getKeyring(), id, {
      limit: 40,
      before: match ? { sortKey: match[1]!, id: match[2]! } : undefined,
    });
    const withMedia = page.entries.filter((e) => e.media.length).map((e) => e.id);
    const [files, voices] = await Promise.all([
      mediaFiles(pool, withMedia),
      voiceStates(pool, getKeyring(), withMedia, transcriptionService() !== undefined),
    ]);
    return json(
      { ...page, entries: page.entries.map((e) => ({ ...e, files: files.get(e.id) ?? [], voices: voices.get(e.id) ?? [] })) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
