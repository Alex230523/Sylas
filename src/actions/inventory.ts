import { createShareLink, resetPublicClaims, revokeShareLink, shareLinkInputSchema } from "../domains/inventory/public-wishlist";
import { adoptUnplaced, lodgingAdoptSchema, lodgingSetSchema, setLodging } from "../domains/inventory/lodgings";
import {
  consumableInputSchema,
  consumableMoveSchema,
  consumablePatchSchema,
  createConsumable,
  moveConsumable,
  removeConsumable,
  updateConsumable,
} from "../domains/inventory/consumables";
import { z } from "zod";
import {
  addAmazonLine,
  addAmazonLineSchema,
  ignoreAmazonLines,
  ignoreAmazonLinesSchema,
  importAmazonOrders,
} from "../domains/inventory/amazon";
import { shelfPatchSchema, updateShelf } from "../domains/homestead/furniture";
import { bookInputSchema, bookPatchSchema, checkCover, createBook, removeBook, setBookCover, updateBook } from "../domains/inventory/books";
import { categoryInputSchema, categoryPatchSchema, createCategory, removeCategory, updateCategory } from "../domains/inventory/categories";
import { acceptGenres, acceptGenresSchema } from "../domains/inventory/genres";
import {
  applyShelving,
  placeItem,
  placeSchema,
  saveSpineColors,
  shelvingSchema,
  spineColorsSchema,
  unplaceItem,
  unplaceSchema,
} from "../domains/inventory/library";
import { closeLoan, loanInputSchema, openLoan } from "../domains/inventory/loans";
import {
  attachDocument,
  checkPhoto,
  createObject,
  detachDocument,
  linkPurchase,
  objectInputSchema,
  objectPatchSchema,
  removeObject,
  setObjectPhoto,
  unlinkPurchase,
  updateObject,
} from "../domains/inventory/objects";
import {
  createWish,
  obtainSchema,
  obtainWish,
  removeWish,
  updateWish,
  wishInputSchema,
  wishPatchSchema,
} from "../domains/inventory/wishes";
import { defineAction } from "./action";

/**
 * Actions de l'inventaire (lot 15). Ranger et compléter — objets, livres,
 * catégories, envies, couvertures, genres, places sur une étagère — une IA
 * le fait seule (ADR 0050). Ce qui engage Alex (un prêt, un achat déclaré,
 * le rangement de toute la bibliothèque) et tout retrait attendent sa
 * validation.
 */

const id = z.uuid();
// Un fichier lu par la porte (`ownerUploadAction`) : l'action en vérifie le contenu.
const fileBytes = z.custom<Buffer>((value) => Buffer.isBuffer(value), "fichier attendu");

export const createObjectAction = defineAction({
  name: "inventory.object.create",
  module: "inventaire",
  summary: "Ajouter un objet",
  effect: "create",
  agents: "autonomous",
  input: objectInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createObject(db, input, actor) }),
});

/**
 * Commandes Amazon (lot 20) : l'import ne crée aucun objet, il remplit une
 * liste à trier ; chaque ajout à l'inventaire est un geste d'Alex.
 */
export const importAmazonAction = defineAction({
  name: "inventory.amazon.import",
  module: "inventaire",
  summary: "Importer l'historique de commandes de l'export Amazon (articles à trier)",
  effect: "create",
  agents: "validation",
  input: z.object({ csv: z.string().min(1).max(30_000_000) }),
  run: ({ db, actor }, input) => importAmazonOrders(db, input.csv, actor),
});

export const addAmazonLineAction = defineAction({
  name: "inventory.amazon.add",
  module: "inventaire",
  summary: "Ajouter à l'inventaire un article commandé sur Amazon",
  effect: "create",
  agents: "validation",
  input: addAmazonLineSchema,
  run: ({ db, actor }, input) => addAmazonLine(db, input, actor),
});

export const ignoreAmazonLinesAction = defineAction({
  name: "inventory.amazon.ignore",
  module: "inventaire",
  summary: "Ignorer des articles commandés sur Amazon (ou tous ceux qui restent à trier)",
  effect: "update",
  agents: "validation",
  input: ignoreAmazonLinesSchema,
  run: ({ db, actor }, input) => ignoreAmazonLines(db, input, actor),
});

export const updateObjectAction = defineAction({
  name: "inventory.object.update",
  module: "inventaire",
  summary: "Modifier un objet",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: objectPatchSchema }),
  run: ({ db, actor }, input) => updateObject(db, input.id, input.patch, actor),
});

export const removeObjectAction = defineAction({
  name: "inventory.object.remove",
  module: "inventaire",
  summary: "Retirer un objet",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeObject(db, input.id, actor),
});

export const setObjectPhotoAction = defineAction({
  name: "inventory.object.photo",
  module: "inventaire",
  summary: "Mettre la photo d'un objet",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, bytes: fileBytes }),
  run: ({ db, actor }, input) => setObjectPhoto(db, input.id, checkPhoto(input.bytes), actor),
});

export const removeObjectPhotoAction = defineAction({
  name: "inventory.object.photo_remove",
  module: "inventaire",
  summary: "Retirer la photo d'un objet",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => setObjectPhoto(db, input.id, null, actor),
});

export const linkPurchaseAction = defineAction({
  name: "inventory.purchase.link",
  module: "inventaire",
  summary: "Relier l'achat (une transaction) à un objet",
  effect: "update",
  agents: "autonomous",
  input: z.object({ objectId: id, transactionId: id }),
  run: ({ db, actor }, input) => linkPurchase(db, input.objectId, input.transactionId, actor),
});

export const unlinkPurchaseAction = defineAction({
  name: "inventory.purchase.unlink",
  module: "inventaire",
  summary: "Détacher l'achat d'un objet",
  effect: "update",
  agents: "validation",
  input: z.object({ objectId: id, transactionId: id }),
  run: ({ db, actor }, input) => unlinkPurchase(db, input.objectId, input.transactionId, actor),
});

export const attachDocumentAction = defineAction({
  name: "inventory.document.attach",
  module: "inventaire",
  summary: "Joindre un document (facture, garantie, notice) à un objet",
  effect: "update",
  agents: "autonomous",
  input: z.object({ objectId: id, documentId: id }),
  run: ({ db, actor }, input) => attachDocument(db, input.objectId, input.documentId, actor),
});

export const detachDocumentAction = defineAction({
  name: "inventory.document.detach",
  module: "inventaire",
  summary: "Détacher un document d'un objet",
  effect: "update",
  agents: "validation",
  input: z.object({ objectId: id, documentId: id }),
  run: ({ db, actor }, input) => detachDocument(db, input.objectId, input.documentId, actor),
});

export const createBookAction = defineAction({
  name: "inventory.book.create",
  module: "inventaire",
  summary: "Ajouter un livre (ou retrouver celui qui existe déjà)",
  effect: "create",
  agents: "autonomous",
  input: bookInputSchema,
  run: ({ db, actor }, input) => createBook(db, input, actor),
});

export const updateBookAction = defineAction({
  name: "inventory.book.update",
  module: "inventaire",
  summary: "Modifier un livre",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: bookPatchSchema }),
  run: ({ db, actor }, input) => updateBook(db, input.id, input.patch, actor),
});

export const removeBookAction = defineAction({
  name: "inventory.book.remove",
  module: "inventaire",
  summary: "Retirer un livre",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeBook(db, input.id, actor),
});

export const setBookCoverAction = defineAction({
  name: "inventory.book.cover",
  module: "inventaire",
  summary: "Mettre la couverture d'un livre",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, bytes: fileBytes }),
  run: ({ db, actor }, input) => setBookCover(db, input.id, checkCover(input.bytes), actor),
});

export const removeBookCoverAction = defineAction({
  name: "inventory.book.cover_remove",
  module: "inventaire",
  summary: "Retirer la couverture d'un livre",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => setBookCover(db, input.id, null, actor),
});

export const saveSpineColorsAction = defineAction({
  name: "inventory.book.spine_colors",
  module: "inventaire",
  summary: "Enregistrer la couleur du dos des livres (calculée depuis leur couverture)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ colors: spineColorsSchema }),
  run: async ({ db, actor }, input) => ({ saved: await saveSpineColors(db, input.colors, actor) }),
});

export const acceptGenresAction = defineAction({
  name: "inventory.book.genres",
  module: "inventaire",
  summary: "Accepter les genres proposés pour des livres",
  effect: "update",
  agents: "autonomous",
  input: z.object({ books: acceptGenresSchema }),
  run: async ({ db, actor }, input) => ({ count: await acceptGenres(db, input.books, actor) }),
});

export const createCategoryAction = defineAction({
  name: "inventory.category.create",
  module: "inventaire",
  summary: "Ajouter une catégorie d'objets",
  effect: "create",
  agents: "autonomous",
  input: categoryInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createCategory(db, input, actor) }),
});

export const updateCategoryAction = defineAction({
  name: "inventory.category.update",
  module: "inventaire",
  summary: "Renommer ou déplacer une catégorie",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: categoryPatchSchema }),
  run: ({ db, actor }, input) => updateCategory(db, input.id, input.patch, actor),
});

export const removeCategoryAction = defineAction({
  name: "inventory.category.remove",
  module: "inventaire",
  summary: "Retirer une catégorie (ses objets passent à la catégorie parente)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeCategory(db, input.id, actor),
});

export const createWishAction = defineAction({
  name: "inventory.wish.create",
  module: "inventaire",
  summary: "Ajouter une envie à la wishlist",
  effect: "create",
  agents: "autonomous",
  input: wishInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createWish(db, input, actor) }),
});

export const updateWishAction = defineAction({
  name: "inventory.wish.update",
  module: "inventaire",
  summary: "Modifier une envie",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: wishPatchSchema }),
  run: ({ db, actor }, input) => updateWish(db, input.id, input.patch, actor),
});

export const obtainWishAction = defineAction({
  name: "inventory.wish.obtain",
  module: "inventaire",
  summary: "Marquer une envie comme obtenue (elle peut devenir un objet)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, obtained: obtainSchema }),
  run: ({ db, actor }, input) => obtainWish(db, input.id, input.obtained, actor),
});

export const removeWishAction = defineAction({
  name: "inventory.wish.remove",
  module: "inventaire",
  summary: "Retirer une envie",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeWish(db, input.id, actor),
});

// ── Consommables (30/12/2026) ────────────────────────────────────────────

export const createConsumableAction = defineAction({
  name: "inventory.consumable.create",
  module: "inventaire",
  summary: "Suivre un consommable (stock et seuil d'alerte)",
  effect: "create",
  agents: "autonomous",
  input: consumableInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createConsumable(db, input, actor) }),
});

export const updateConsumableAction = defineAction({
  name: "inventory.consumable.update",
  module: "inventaire",
  summary: "Modifier un consommable (nom, stock, seuil, rangement)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: consumablePatchSchema }),
  run: ({ db, actor }, input) => updateConsumable(db, input.id, input.patch, actor),
});

export const moveConsumableAction = defineAction({
  name: "inventory.consumable.move",
  module: "inventaire",
  summary: "Entamer une unité d'un consommable, ou noter un rachat",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, move: consumableMoveSchema }),
  run: ({ db, actor }, input) => moveConsumable(db, input.id, input.move, actor),
});

export const removeConsumableAction = defineAction({
  name: "inventory.consumable.remove",
  module: "inventaire",
  summary: "Ne plus suivre un consommable",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeConsumable(db, input.id, actor),
});

// ── Lien public de la wishlist (30/12/2026) : jamais pour un agent ───────

export const createWishlistLinkAction = defineAction({
  name: "inventory.wishlist.link.create",
  module: "inventaire",
  summary: "Créer un lien de partage de la wishlist (sans compte)",
  effect: "create",
  agents: "forbidden",
  input: shareLinkInputSchema,
  run: ({ db, actor }, input) => createShareLink(db, input, actor),
});

export const revokeWishlistLinkAction = defineAction({
  name: "inventory.wishlist.link.revoke",
  module: "inventaire",
  summary: "Retirer un lien de partage de la wishlist",
  effect: "delete",
  agents: "forbidden",
  input: z.object({ id }),
  run: ({ db, actor }, input) => revokeShareLink(db, input.id, actor),
});

export const resetWishlistClaimsAction = defineAction({
  name: "inventory.wishlist.claims.reset",
  module: "inventaire",
  summary: "Remettre à zéro ce que les visiteurs du lien ont coché (sans le voir)",
  effect: "delete",
  agents: "forbidden",
  input: z.object({}),
  run: ({ db, actor }) => resetPublicClaims(db, actor),
});

// ── Logements (30/12/2026) ───────────────────────────────────────────────

export const setLodgingAction = defineAction({
  name: "inventory.lodging.set",
  module: "inventaire",
  summary: "Dire dans quel logement un objet ou un consommable est rangé",
  effect: "update",
  agents: "autonomous",
  input: lodgingSetSchema,
  run: ({ db, actor }, input) => setLodging(db, input, actor),
});

export const adoptLodgingAction = defineAction({
  name: "inventory.lodging.adopt",
  module: "inventaire",
  summary: "Ranger dans un logement tout ce qui n'en a pas encore",
  effect: "update",
  agents: "validation",
  input: lodgingAdoptSchema,
  run: ({ db, actor }, input) => adoptUnplaced(db, input, actor),
});

export const openLoanAction = defineAction({
  name: "inventory.loan.open",
  module: "inventaire",
  summary: "Noter un prêt (prêté à quelqu'un, ou emprunté)",
  effect: "create",
  agents: "validation",
  input: z.object({ itemId: id, loan: loanInputSchema }),
  run: async ({ db, actor }, input) => ({ id: await openLoan(db, input.itemId, input.loan, actor) }),
});

export const closeLoanAction = defineAction({
  name: "inventory.loan.close",
  module: "inventaire",
  summary: "Noter le retour d'un prêt",
  effect: "update",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => closeLoan(db, input.id, actor),
});

export const updateShelfAction = defineAction({
  name: "inventory.shelf.update",
  module: "inventaire",
  summary: "Régler une étagère (genre, nom)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: shelfPatchSchema }),
  run: ({ db, actor }, input) => updateShelf(db, input.id, input.patch, actor),
});

export const placeItemAction = defineAction({
  name: "inventory.shelf.place",
  module: "inventaire",
  summary: "Ranger un livre ou un objet sur une étagère",
  effect: "update",
  agents: "autonomous",
  input: placeSchema,
  run: async ({ db, actor }, input) => ({ position: await placeItem(db, input, actor) }),
});

export const unplaceItemAction = defineAction({
  name: "inventory.shelf.unplace",
  module: "inventaire",
  summary: "Sortir un livre ou un objet de son étagère",
  effect: "update",
  agents: "autonomous",
  input: unplaceSchema,
  run: ({ db, actor }, input) => unplaceItem(db, input, actor),
});

export const applyShelvingAction = defineAction({
  name: "inventory.shelving.apply",
  module: "inventaire",
  summary: "Ranger toute la bibliothèque selon la proposition",
  effect: "update",
  agents: "validation",
  input: shelvingSchema,
  run: ({ db, actor }, input) => applyShelving(db, input, actor),
});
