import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/inventaire/prets { itemId, … } — note un prêt. Action `inventory.loan.open`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(
      await ownerAction(
        request,
        "inventory.loan.open",
        (body) => {
          const { itemId, ...loan } = (body ?? {}) as Record<string, unknown>;
          return { itemId, loan };
        },
        { maxBytes: 4096 },
      ),
      { status: 201 },
    );
  } catch (error) {
    return failure(error);
  }
}
