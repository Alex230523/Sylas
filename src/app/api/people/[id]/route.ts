import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/people/:id — modifie une personne (les champs de la fiche partent vers iCloud) — `crm.person.update`
 * DELETE /api/people/:id — supprime la personne, dans iCloud aussi pour une fiche d'iCloud — `crm.person.delete`
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({
      person: await ownerAction(request, "crm.person.update", (body) => {
        // Le surnom reste dans SYLAS : il voyage à côté des champs de la fiche.
        const { nickname, ...patch } = (body ?? {}) as Record<string, unknown>;
        return { id, patch, nickname };
      }),
    });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "crm.person.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
