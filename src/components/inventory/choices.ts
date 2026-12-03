import { BOOK_FORMATS, BOOK_STATUSES, OBJECT_CATEGORIES, WISH_PRIORITIES } from "@/domains/inventory/format";
import type { Option } from "./forms";

/** Listes de choix des formulaires de l'Inventaire, depuis les libellés du cœur. */
const options = (labels: Record<string, string>): Option[] => Object.entries(labels).map(([id, label]) => ({ id, label }));

export const bookStatusOptions = options(BOOK_STATUSES);
export const bookFormatOptions = options(BOOK_FORMATS);
export const objectCategoryOptions = options(OBJECT_CATEGORIES);
export const wishPriorityOptions = options(WISH_PRIORITIES);
