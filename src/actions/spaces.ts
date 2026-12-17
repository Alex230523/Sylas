import { z } from "zod";
import { cancelBorrowRequest, requestBorrow } from "../domains/inventory/shared-library";
import { releaseWish, reserveWish, wishReservationSchema } from "../domains/inventory/shared-wishlist";
import { forgetMemberWatch } from "../domains/streameo/shared-streameo";
import {
  addSharedChecklistItem,
  sharedChecklistItemSchema,
  sharedChecklistToggleSchema,
  toggleSharedChecklistItem,
} from "../domains/travel/shared-trips";
import { AppError } from "../lib/errors";
import { defineAction, type ActionContext } from "./action";

/**
 * Actions des espaces partagés (lot 16, ADR 0046) : ce qu'un proche peut
 * faire dans un espace qu'Alex lui a ouvert. Chaque action déclare son espace
 * et son niveau ; la règle commune (`authorize`) les compare aux espaces du
 * proche, relus en base. Une IA n'agit jamais au nom d'un proche.
 */

/** L'auteur de la demande : ces actions n'ont de sens que pour un proche. */
function memberOf(ctx: ActionContext): string {
  if (ctx.principal.kind !== "member") throw new AppError("FORBIDDEN", "réservé aux proches");
  return ctx.principal.userId;
}

const book = z.object({ bookId: z.uuid() });

export const requestBorrowAction = defineAction({
  name: "library.borrow.request",
  module: "inventaire",
  summary: "Demander à Alex de prêter un livre (une tâche naît chez lui)",
  effect: "create",
  agents: "forbidden",
  space: { id: "livres", level: "write" },
  input: book,
  run: (ctx, input) => requestBorrow(ctx.db, memberOf(ctx), input.bookId, ctx.actor),
});

export const cancelBorrowAction = defineAction({
  name: "library.borrow.cancel",
  module: "inventaire",
  summary: "Retirer sa demande de livre",
  effect: "delete",
  agents: "forbidden",
  space: { id: "livres", level: "write" },
  input: book,
  run: (ctx, input) => cancelBorrowRequest(ctx.db, memberOf(ctx), input.bookId, ctx.actor),
});

export const forgetMyWatchAction = defineAction({
  name: "streameo.watch.forget_mine",
  module: "maison-streameo",
  summary: "Oublier une lecture d'un de ses profils Streameo",
  effect: "delete",
  agents: "forbidden",
  space: { id: "streameo", level: "write" },
  input: z.object({ id: z.uuid() }),
  run: (ctx, input) => forgetMemberWatch(ctx.db, memberOf(ctx), input.id, ctx.actor),
});

export const addTripChecklistItemAction = defineAction({
  name: "travel.shared_checklist.add",
  module: "voyages",
  summary: "Ajouter une chose à préparer à un voyage partagé (une tâche reliée au voyage)",
  effect: "create",
  agents: "forbidden",
  space: { id: "vacances", level: "write" },
  input: sharedChecklistItemSchema,
  run: (ctx, input) => addSharedChecklistItem(ctx.db, memberOf(ctx), input, ctx.actor),
});

export const toggleTripChecklistItemAction = defineAction({
  name: "travel.shared_checklist.toggle",
  module: "voyages",
  summary: "Cocher ou décocher une ligne de la checklist d'un voyage partagé",
  effect: "update",
  agents: "forbidden",
  space: { id: "vacances", level: "write" },
  input: sharedChecklistToggleSchema,
  run: (ctx, input) => toggleSharedChecklistItem(ctx.db, memberOf(ctx), input, ctx.actor),
});

export const reserveWishAction = defineAction({
  name: "wishlist.reserve",
  module: "inventaire",
  summary: "Dire « déjà pris » pour une envie d'Alex (les autres proches le voient, Alex jamais)",
  effect: "create",
  agents: "forbidden",
  space: { id: "wishlist", level: "write" },
  input: wishReservationSchema,
  run: (ctx, input) => reserveWish(ctx.db, memberOf(ctx), input, ctx.actor),
});

export const releaseWishAction = defineAction({
  name: "wishlist.release",
  module: "inventaire",
  summary: "Rendre une envie qu'on avait prise",
  effect: "delete",
  agents: "forbidden",
  space: { id: "wishlist", level: "write" },
  input: wishReservationSchema,
  run: (ctx, input) => releaseWish(ctx.db, memberOf(ctx), input, ctx.actor),
});
