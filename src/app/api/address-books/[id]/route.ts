import { addressBookUpdateSchema, updateAddressBook } from "@/domains/crm/address-books";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/address-books/:id { syncEnabled?, isDefault? } — réglages d'un carnet de contacts. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, addressBookUpdateSchema);
    return json({ addressBook: await updateAddressBook(getPool(), id, input, "owner", requestMeta(request)) });
  } catch (error) {
    return failure(error);
  }
}
