import { galleryQuery, threadGallery } from "@/domains/messages/medias";
import { voiceStates } from "@/domains/messages/transcripts";
import { transcriptionService } from "@/lib/env";
import { isModuleEnabled } from "@/lib/modules/settings";
import { AppError } from "@/lib/errors";
import { failure, json, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/messages/fils/:id/galerie?onglet=…&q=…&auteur=…&du=…&au=…&avant=<clé>:<id> — pièces et liens d'une conversation. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const pool = getPool();
    if (!(await isModuleEnabled(pool, "messages"))) throw new AppError("CONFLICT", "Le module Messages est coupé.");
    const p = new URL(request.url).searchParams;
    const before = p.get("avant");
    const match = before ? /^(.{1,120}):([0-9a-f-]{36})$/i.exec(before) : null;
    if (before && !match) throw new AppError("INVALID_INPUT", "Curseur invalide.");
    const input = galleryQuery.parse({
      tab: p.get("onglet") ?? undefined,
      q: p.get("q") ?? undefined,
      author: p.get("auteur") ?? undefined,
      from: p.get("du") || undefined,
      to: p.get("au") || undefined,
      before: match ? { sortKey: match[1]!, id: match[2]! } : undefined,
    });
    const gallery = await threadGallery(pool, getKeyring(), id, input);
    const voices =
      input.tab === "vocaux"
        ? await voiceStates(pool, getKeyring(), [...new Set(gallery.items.map((i) => i.entryId))], transcriptionService() !== undefined)
        : null;
    return json(
      { ...gallery, items: gallery.items.map((i) => ({ ...i, voice: voices?.get(i.entryId)?.find((v) => v.index === i.index) ?? null })) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
