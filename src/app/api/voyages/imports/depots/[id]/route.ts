import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/voyages/imports/depots/:id — valide un dépôt du dossier surveillé (`travel.deposit.apply`) ;
 * DELETE — l'écarte sans rien importer (`travel.deposit.dismiss`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(
      await ownerAction(
        request,
        "travel.deposit.apply",
        (body) => ({ id, options: (body as { options?: unknown } | null)?.options ?? {} }),
        {
          maxBytes: 2 * 1024 * 1024,
        },
      ),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "travel.deposit.dismiss", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
