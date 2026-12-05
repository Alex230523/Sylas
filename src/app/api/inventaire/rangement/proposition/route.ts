import { shelvingProposal, shelvingSchema } from "@/domains/inventory/library";
import { shelfName } from "@/domains/inventory/library-format";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/inventaire/rangement/proposition — ce que SYLAS propose de ranger
 * où, par genre (rien n'est écrit) : Alex regarde, puis applique.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, shelvingSchema, 1024);
    const p = await shelvingProposal(getPool(), input);
    const columns = new Map<string, number>();
    for (const s of p.shelves) columns.set(s.partId, Math.max(columns.get(s.partId) ?? 0, s.col + 1));
    const shelves = new Map(p.shelves.map((s) => [s.id, s]));
    const byShelf = new Map<string, string[]>();
    for (const pl of p.placements) byShelf.set(pl.shelfId, [...(byShelf.get(pl.shelfId) ?? []), p.books.get(pl.bookId)?.title ?? ""]);
    return json({
      placed: p.placements.length,
      labels: p.labels.length,
      withoutGenre: p.withoutGenre,
      shelves: [...byShelf.entries()].map(([id, titles]) => {
        const s = shelves.get(id)!;
        const label = p.labels.find((l) => l.shelfId === id)?.genre ?? s.genre;
        return { id, partId: s.partId, name: shelfName(s, columns.get(s.partId) ?? 1), genre: label, titles };
      }),
      unplaced: p.unplaced.map((u) => ({ title: p.books.get(u.bookId)?.title ?? "", reason: u.reason })),
    });
  } catch (error) {
    return failure(error);
  }
}
