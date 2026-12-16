import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/address-books/:id { syncEnabled?, isDefault? } — réglages d'un carnet de contacts. Action `crm.address_book.update`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ addressBook: await ownerAction(request, "crm.address_book.update", (settings) => ({ id, settings })) });
  } catch (error) {
    return failure(error);
  }
}
