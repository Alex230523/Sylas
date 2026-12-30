import { addDays } from "../../lib/time";

/**
 * Inventaire (lot 8, ADR 0034) : listes, libellés et calculs purs — ISBN,
 * états, garanties, prêts, valeurs pour l'assurance, et la traduction des
 * libellés des bases Notion (Library, Wishlist).
 */

// ── ISBN ─────────────────────────────────────────────────────────────────

/** Chiffres seulement (le « X » final d'un ISBN-10 est gardé). */
export function isbnDigits(value: string): string {
  return value.toUpperCase().replace(/[^0-9X]/g, "");
}

function isbn13CheckDigit(first12: string): number {
  const sum = [...first12].reduce((s, c, i) => s + Number(c) * (i % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

export function isValidIsbn13(value: string): boolean {
  return /^97[89]\d{10}$/.test(value) && isbn13CheckDigit(value.slice(0, 12)) === Number(value[12]);
}

export function isValidIsbn10(value: string): boolean {
  if (!/^\d{9}[\dX]$/.test(value)) return false;
  const sum = [...value].reduce((s, c, i) => s + (c === "X" ? 10 : Number(c)) * (10 - i), 0);
  return sum % 11 === 0;
}

/**
 * ISBN tapé ou scanné (avec tirets, espaces, en 10 ou 13 chiffres) → ISBN-13,
 * ou `null` s'il n'est pas valide. Un code-barres EAN-13 qui n'est pas un
 * livre (un code 5410… de supermarché) n'est pas un ISBN.
 */
export function normalizeIsbn(value: string): string | null {
  const digits = isbnDigits(value);
  if (digits.length === 13) return isValidIsbn13(digits) ? digits : null;
  if (digits.length === 10 && isValidIsbn10(digits)) {
    const first12 = `978${digits.slice(0, 9)}`;
    return `${first12}${isbn13CheckDigit(first12)}`;
  }
  return null;
}

/** « 978-2-07-036822-8 » : lisible, sans prétendre connaître les groupes exacts. */
export function formatIsbn(isbn13: string): string {
  return `${isbn13.slice(0, 3)}-${isbn13.slice(3, 4)}-${isbn13.slice(4, 9)}-${isbn13.slice(9, 12)}-${isbn13.slice(12)}`;
}

// ── Livres ───────────────────────────────────────────────────────────────

export const BOOK_STATUSES = {
  wishlist: "Envie",
  to_read: "À lire",
  reading: "En cours",
  read: "Lu",
  abandoned: "Abandonné",
} as const;
export type BookStatus = keyof typeof BOOK_STATUSES;
export const BOOK_STATUS_IDS = Object.keys(BOOK_STATUSES) as [BookStatus, ...BookStatus[]];

export const BOOK_FORMATS = { paper: "Papier", ebook: "Numérique", audio: "Audio" } as const;
export type BookFormat = keyof typeof BOOK_FORMATS;
export const BOOK_FORMAT_IDS = Object.keys(BOOK_FORMATS) as [BookFormat, ...BookFormat[]];

/**
 * Dates de lecture d'un changement d'état : commencer pose le début, finir
 * pose la fin (et le début s'il manquait) ; une date déjà là n'est jamais
 * écrasée.
 */
export function readingDates(
  status: BookStatus,
  current: { startedOn: string | null; finishedOn: string | null },
  today: string,
): { startedOn: string | null; finishedOn: string | null } {
  if (status === "reading") return { startedOn: current.startedOn ?? today, finishedOn: null };
  if (status === "read") return { startedOn: current.startedOn ?? current.finishedOn ?? today, finishedOn: current.finishedOn ?? today };
  return current;
}

// ── Objets ───────────────────────────────────────────────────────────────

export const OBJECT_CATEGORIES = {
  electronique: "Électronique",
  informatique: "Informatique",
  electromenager: "Électroménager",
  mobilier: "Mobilier",
  outil: "Outil",
  sport: "Sport",
  vetement: "Vêtement",
  bijou: "Bijou, montre",
  art: "Art, décoration",
  vehicule: "Véhicule, vélo",
  musique: "Instrument de musique",
  jeu: "Jeu, console",
  collection: "Objet de collection",
  // Lot 12B : premiers niveaux ajoutés ; les catégories se modifient dans Inventaire › Objets › Catégories.
  antiquite: "Antiquité",
  utilitaire: "Utilitaire",
  autre: "Autre",
} as const;
export type ObjectCategory = keyof typeof OBJECT_CATEGORIES;
export const OBJECT_CATEGORY_IDS = Object.keys(OBJECT_CATEGORIES) as [ObjectCategory, ...ObjectCategory[]];

/** Une garantie qui finit dans moins de 30 jours mérite un rappel. */
export const WARRANTY_NOTICE_DAYS = 30;

export type WarrantyState = "none" | "active" | "ending" | "expired";

export function warrantyState(warrantyUntil: string | null, today: string): WarrantyState {
  if (!warrantyUntil) return "none";
  if (warrantyUntil < today) return "expired";
  return warrantyUntil <= addDays(today, WARRANTY_NOTICE_DAYS) ? "ending" : "active";
}

export const WARRANTY_LABELS: Record<WarrantyState, string> = {
  none: "Sans garantie notée",
  active: "Sous garantie",
  ending: "Garantie bientôt finie",
  expired: "Garantie finie",
};

/** Valeur à déclarer : la valeur notée, sinon le prix d'achat. */
export function insuredValue(o: { valueCents: number | null; priceCents: number | null }): number {
  return o.valueCents ?? o.priceCents ?? 0;
}

/** Totaux pour l'assureur, par pièce (les objets sans pièce sous « Sans pièce »). */
export function insuranceTotals<T extends { room: string | null; valueCents: number | null; priceCents: number | null }>(
  objects: readonly T[],
): { rooms: { room: string; count: number; valueCents: number }[]; totalCents: number; unvalued: number } {
  const rooms = new Map<string, { count: number; valueCents: number }>();
  let unvalued = 0;
  for (const o of objects) {
    const room = o.room?.trim() || "Sans pièce";
    const entry = rooms.get(room) ?? { count: 0, valueCents: 0 };
    entry.count++;
    entry.valueCents += insuredValue(o);
    if (o.valueCents === null && o.priceCents === null) unvalued++;
    rooms.set(room, entry);
  }
  const list = [...rooms.entries()]
    .map(([room, v]) => ({ room, ...v }))
    .sort((a, b) => b.valueCents - a.valueCents || a.room.localeCompare(b.room));
  return { rooms: list, totalCents: list.reduce((s, r) => s + r.valueCents, 0), unvalued };
}

// ── Wishlist ─────────────────────────────────────────────────────────────

// 30/12/2026 : les mots d'Alex, ceux de sa page Notion, dans leur ordre. « Pourquoi pas » reste pour les envies d'avant.
export const WISH_PRIORITIES = {
  high: "Alex très heureux",
  medium: "Alex heureux",
  work: "Nécessité pour le travail",
  goal: "Utile pour objectif perso",
  low: "Pourquoi pas",
  someday: "Quand je serai riche",
} as const;
export type WishPriority = keyof typeof WISH_PRIORITIES;
export const WISH_PRIORITY_IDS = Object.keys(WISH_PRIORITIES) as [WishPriority, ...WishPriority[]];

// ── Prêts ────────────────────────────────────────────────────────────────

export type LoanDirection = "out" | "in";

export type LoanState = "returned" | "open" | "due_soon" | "overdue";

export function loanState(loan: { dueOn: string | null; returnedOn: string | null }, today: string): LoanState {
  if (loan.returnedOn) return "returned";
  if (!loan.dueOn) return "open";
  if (loan.dueOn < today) return "overdue";
  return loan.dueOn <= addDays(today, 3) ? "due_soon" : "open";
}

/** Titre de la tâche de rappel : « Récupérer « Dune » chez Sam » ou « Rendre « Perceuse » à Sam ». */
export function loanTaskTitle(direction: LoanDirection, title: string, person: string): string {
  const short = title.length > 120 ? `${title.slice(0, 117)}…` : title;
  return direction === "out" ? `Récupérer « ${short} » chez ${person}` : `Rendre « ${short} » à ${person}`;
}

// ── Images (couvertures, photos) ─────────────────────────────────────────

export type ImageType = "image/jpeg" | "image/png" | "image/webp";

/** Type RÉEL d'une image, d'après ses octets : JPEG, PNG ou WebP seulement (le navigateur doit pouvoir l'afficher). */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "image/png";
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

// ── Import Notion (Library, Wishlist) ────────────────────────────────────

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** États des deux modèles de bibliothèque Notion d'Alex (« Want to read », « Ready to Start »…). */
export function bookStatusFromNotion(value: string | null | undefined): BookStatus | null {
  const v = fold(value ?? "");
  if (!v) return null;
  if (["read", "finished", "lu", "termine"].includes(v)) return "read";
  if (["currently reading", "reading", "en cours"].includes(v)) return "reading";
  if (["want to read", "ready to start", "a lire", "to read"].includes(v)) return "to_read";
  if (["wishlist", "envie"].includes(v)) return "wishlist";
  if (["abandoned", "abandonne", "dnf"].includes(v)) return "abandoned";
  return null;
}

export function bookFormatFromNotion(value: string | null | undefined): BookFormat | null {
  const v = fold(value ?? "");
  if (!v) return null;
  if (["hardcover", "paperback", "physical", "papier", "poche", "broche"].includes(v)) return "paper";
  if (["ebook", "e book", "digital", "kindle", "numerique"].includes(v)) return "ebook";
  if (["audiobook", "audio", "livre audio"].includes(v)) return "audio";
  return null;
}

/** « ⭐️⭐️⭐️ », « ☆☆☆☆ » ou « 4/5 » → 1 à 5. */
export function ratingFromNotion(value: string | null | undefined): number | null {
  if (!value) return null;
  const stars = [...value].filter((c) => c === "★" || c === "☆" || c === "⭐").length;
  if (stars >= 1 && stars <= 5) return stars;
  const n = /([1-5])\s*(?:\/\s*5)?/.exec(value);
  return n ? Number(n[1]) : null;
}

/** Priorités de la wishlist d'Alex (« Alex très heureux », « Quand je serai riche »…). */
export function wishPriorityFromNotion(value: string | null | undefined): WishPriority | null {
  const v = fold(value ?? "");
  if (!v) return null;
  if (v.includes("tres heureux")) return "high";
  if (v.includes("necessite")) return "work";
  if (v.includes("utile")) return "goal";
  if (v.includes("heureux")) return "medium";
  if (v.includes("riche") || v.includes("un jour")) return "someday";
  if (v.includes("pourquoi pas") || v === "low" || v === "basse") return "low";
  return null;
}

/**
 * Clé d'un titre pour reconnaître le même livre : minuscules, sans accents ni
 * ponctuation, sans article de tête (« Le Petit Prince » = « petit prince »).
 */
export function titleKey(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(le|la|les|l|un|une|des|the|a|an)\s+/, "")
    .replace(/\s+/g, " ");
}

/** Nom de famille d'un auteur (dernier mot), pour comparer « A. Camus » et « Albert Camus ». */
function lastName(author: string): string {
  const parts = titleKey(author).split(" ");
  return parts.at(-1) ?? "";
}

/**
 * Le même livre ? Même titre (sans tenir compte des accents ni de l'article,
 * ou l'un est le début de l'autre : « Dune » et « Dune : tome 1 »), et au moins
 * un nom d'auteur en commun quand les deux fiches en ont.
 */
export function sameBook(a: { title: string; authors: string[] }, b: { title: string; authors: string[] }): boolean {
  const ka = titleKey(a.title);
  const kb = titleKey(b.title);
  if (!ka || !kb) return false;
  const titleMatch = ka === kb || (Math.min(ka.length, kb.length) >= 4 && (ka.startsWith(`${kb} `) || kb.startsWith(`${ka} `)));
  if (!titleMatch) return false;
  if (!a.authors.length || !b.authors.length) return true;
  const names = new Set(a.authors.map(lastName).filter(Boolean));
  return b.authors.some((x) => names.has(lastName(x)));
}

/**
 * Les livres mis en avant sur la vue d'ensemble : ceux en cours de lecture d'abord, puis les derniers ajoutés,
 * sans doublon. `limit` au plus : c'est un aperçu, la liste complète est dans « Livres ».
 */
export function featuredBooks<T extends { id: string; status: string; createdAt: Date }>(books: readonly T[], limit = 6): T[] {
  const reading = books.filter((b) => b.status === "reading");
  const recent = books.filter((b) => b.status !== "reading").sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return [...reading, ...recent].slice(0, limit);
}
