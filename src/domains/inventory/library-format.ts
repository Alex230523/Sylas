/**
 * Bibliothèque en 3D (lot 12, ADR 0039) : listes, mesures et calculs purs —
 * genres et leur lecture dans les sujets d'Open Library, reliures et mesures
 * estimées d'un livre, découpe d'un meuble en étagères, place prise sur une
 * étagère, et la proposition de rangement par genre.
 *
 * Aucun import de base, de Next ni de Three.js : le serveur, la page et la
 * scène 3D s'en servent tels quels.
 */

// ── Genres ───────────────────────────────────────────────────────────────

/** Les genres d'une étagère (une liste courte : le pré-tri range par genre, l'ordre est celui d'une librairie). */
export const BOOK_GENRES = {
  novel: "Romans",
  crime: "Polars et thrillers",
  sf: "Science-fiction et fantasy",
  classic: "Classiques",
  poetry: "Poésie et théâtre",
  history: "Histoire",
  philosophy: "Philosophie",
  science: "Sciences",
  society: "Société, politique, économie",
  biography: "Biographies et mémoires",
  art: "Art, design, architecture",
  cooking: "Cuisine",
  travel: "Voyages",
  nature: "Nature, jardin, autonomie",
  practical: "Pratique et technique",
  wellbeing: "Santé, sport, développement personnel",
  spirituality: "Religions et spiritualité",
  comics: "BD et mangas",
  youth: "Jeunesse",
  reference: "Dictionnaires et références",
  other: "Autres",
} as const;
export type BookGenre = keyof typeof BOOK_GENRES;
export const BOOK_GENRE_IDS = Object.keys(BOOK_GENRES) as [BookGenre, ...BookGenre[]];

/** Plain text, sans accents, en minuscules. */
export function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Mots qui désignent un genre dans les sujets d'Open Library (anglais surtout,
 * un peu de français). L'ordre compte : « science fiction » avant « fiction »,
 * « detective » avant « fiction ».
 */
const SUBJECT_RULES: { genre: BookGenre; words: RegExp }[] = [
  { genre: "comics", words: /\b(comic|comics|bande dessinee|bandes dessinees|graphic novel|manga)\b/ },
  { genre: "youth", words: /\b(juvenile|children'?s|jeunesse|young adult)\b/ },
  { genre: "sf", words: /\b(science fiction|fantasy|dystopi|space opera|fantastique)/ },
  { genre: "crime", words: /\b(detective|mystery|crime|thriller|suspense|policier|polar)/ },
  { genre: "poetry", words: /\b(poetry|poems|poesie|drama|theatre|plays)\b/ },
  { genre: "cooking", words: /\b(cook|cookery|cooking|recipes|cuisine|gastronom)/ },
  { genre: "travel", words: /\b(travel|voyage|guidebooks?|description and travel)\b/ },
  {
    genre: "nature",
    words: /\b(garden|gardening|jardin|ecology|ecologie|permaculture|agricultur|natural history|plants|botan|self-sufficien|homestead)/,
  },
  {
    genre: "practical",
    words: /\b(handbooks?|manuals?|do-it-yourself|diy|carpentry|woodwork|computer|programming|engineering|technolog|bricolage)/,
  },
  {
    genre: "wellbeing",
    words: /\b(self-help|self-actualization|health|nutrition|fitness|sport|psychology|personal development|developpement personnel)/,
  },
  { genre: "spirituality", words: /\b(religion|religious|spiritual|bible|buddhis|islam|christian|theolog|meditation)/ },
  { genre: "biography", words: /\b(biography|autobiography|memoirs?|biographie)/ },
  { genre: "philosophy", words: /\b(philosoph)/ },
  { genre: "history", words: /\b(history|historical|histoire|world war|antiquit|middle ages)/ },
  { genre: "society", words: /\b(politic|economic|economy|sociology|social|business|management|law|droit|societe)/ },
  { genre: "science", words: /\b(science|physics|biology|chemistry|mathemati|astronom|evolution|neuroscience)/ },
  { genre: "art", words: /\b(art|arts|architecture|design|photograph|painting|music|musique)\b/ },
  { genre: "reference", words: /\b(dictionar|encyclop|grammar|language|langue)/ },
  { genre: "classic", words: /\b(classic|classics|classiques)\b/ },
  { genre: "novel", words: /\b(fiction|novel|roman|romans)\b/ },
];

/**
 * Genre lu dans les sujets d'Open Library, ou `null` quand c'est flou (aucun
 * mot reconnu, ou deux genres à égalité) : Claude est alors consulté.
 * « Fiction » seul ne départage rien face à un genre précis (un polar est
 * aussi « fiction »).
 */
export function genreFromSubjects(subjects: readonly string[]): BookGenre | null {
  const votes = new Map<BookGenre, number>();
  for (const subject of subjects.slice(0, 30)) {
    const s = fold(subject);
    const rule = SUBJECT_RULES.find((r) => r.words.test(s));
    if (rule) votes.set(rule.genre, (votes.get(rule.genre) ?? 0) + 1);
  }
  if (votes.size > 1) votes.delete("novel");
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return null;
  if (ranked.length > 1 && ranked[0]![1] === ranked[1]![1]) return null;
  return ranked[0]![0];
}

// ── Reliures et mesures d'un livre ───────────────────────────────────────

export const BINDINGS = {
  pocket: { label: "Poche", heightCm: 18, coverMm: 1 },
  paperback: { label: "Broché", heightCm: 22, coverMm: 1.5 },
  hardcover: { label: "Relié", heightCm: 24, coverMm: 6 },
  large: { label: "Grand format (beau livre)", heightCm: 30, coverMm: 6 },
  comic: { label: "Album (BD)", heightCm: 30, coverMm: 3 },
} as const;
export type Binding = keyof typeof BINDINGS;
export const BINDING_IDS = Object.keys(BINDINGS) as [Binding, ...Binding[]];

/** Épaisseur d'une feuille (deux pages) d'un papier courant, en millimètres. */
const LEAF_MM = 0.12;
/** Épaisseur supposée d'un livre dont on ne connaît pas le nombre de pages. */
const UNKNOWN_THICKNESS_MM = 25;

export type BookSize = { binding: Binding; pages: number | null; heightCm: number | null; thicknessMm: number | null };

/** Mesures d'un livre : celles saisies par Alex, sinon estimées (hauteur d'après la reliure, épaisseur d'après les pages). */
export function bookDimensions(book: BookSize): { heightCm: number; thicknessMm: number; estimated: boolean } {
  const b = BINDINGS[book.binding];
  const thickness =
    book.thicknessMm ?? (book.pages ? Math.round((Math.ceil(book.pages / 2) * LEAF_MM + b.coverMm) * 10) / 10 : UNKNOWN_THICKNESS_MM);
  return {
    heightCm: book.heightCm ?? b.heightCm,
    thicknessMm: Math.max(2, thickness),
    estimated: book.thicknessMm === null || book.heightCm === null,
  };
}

/** Largeur supposée d'un objet dont on ne connaît pas les mesures (lot 12B), en millimètres. */
export const UNKNOWN_OBJECT_WIDTH_MM = 150;
/** Hauteur supposée d'un objet sans mesures, en centimètres. */
export const UNKNOWN_OBJECT_HEIGHT_CM = 20;

/**
 * Place d'un objet sur une étagère (lot 12B) : sa largeur occupe l'étagère
 * comme l'épaisseur d'un livre. Sans mesures, une estimation prudente.
 */
export function objectFootprint(object: { widthCm: number | null; heightCm: number | null }): {
  widthMm: number;
  heightCm: number;
  estimated: boolean;
} {
  return {
    widthMm: object.widthCm === null ? UNKNOWN_OBJECT_WIDTH_MM : Math.max(2, Math.round(object.widthCm * 10)),
    heightCm: object.heightCm ?? UNKNOWN_OBJECT_HEIGHT_CM,
    estimated: object.widthCm === null || object.heightCm === null,
  };
}

/** Couleur d'un dos sans couverture : une teinte calme tirée du titre (toujours la même pour un livre). */
export function fallbackSpineColor(title: string): string {
  const palette = ["#7A4E3A", "#2F4A63", "#5B6B3A", "#8A6A2E", "#4E3F63", "#3E5E5A", "#7C3B3B", "#4A4A4A", "#6B5440", "#2E5A7A"];
  let hash = 0;
  for (const c of title) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length]!;
}

/** Nom de famille d'un auteur, pour l'ordre alphabétique (« Victor Hugo » → « hugo »). */
export function authorSortKey(authors: readonly string[]): string {
  const first = authors[0]?.trim();
  if (!first) return "~";
  // « Hugo, Victor » : déjà le nom d'abord.
  if (first.includes(",")) return fold(first.split(",")[0]!.trim());
  const words = first.split(/\s+/);
  return fold(words[words.length - 1]!);
}

// ── Meubles et étagères ──────────────────────────────────────────────────

/** Épaisseur d'une planche ou d'un montant, en centimètres. */
export const BOARD_CM = 2;

export type ShelfLayout = { columns: number; rows: number };
export type ShelfCell = { col: number; row: number; widthCm: number; heightCm: number; depthCm: number };

/**
 * Découpe un meuble (dimensions extérieures en mètres) en cases égales :
 * `columns` colonnes de `rows` étagères, planches et montants de 2 cm déduits.
 */
export function shelfCells(furniture: { w: number; d: number; h: number }, layout: ShelfLayout): ShelfCell[] {
  const round = (n: number) => Math.round(n * 10) / 10;
  const width = round((furniture.w * 100 - BOARD_CM * (layout.columns + 1)) / layout.columns);
  const height = round((furniture.h * 100 - BOARD_CM * (layout.rows + 1)) / layout.rows);
  const depth = round(Math.max(5, furniture.d * 100 - BOARD_CM));
  if (width < 5 || height < 5) return [];
  const cells: ShelfCell[] = [];
  for (let col = 0; col < layout.columns; col++)
    for (let row = 0; row < layout.rows; row++) cells.push({ col, row, widthCm: width, heightCm: height, depthCm: depth });
  return cells;
}

/** Hauteur libre supposée au-dessus d'une table ou d'un lit (lot 12B), en centimètres. */
export const SURFACE_FREE_CM = 60;

/** Le dessus d'une table, d'un siège ou d'un lit (lot 12B) : une seule « étagère », toute la surface, 60 cm libres au-dessus. */
export function surfaceCell(furniture: { w: number; d: number }): ShelfCell {
  const round = (n: number) => Math.round(n * 10) / 10;
  return { col: 0, row: 0, widthCm: round(furniture.w * 100), heightCm: SURFACE_FREE_CM, depthCm: round(furniture.d * 100) };
}

/** « Colonne 2, étagère 3 » (comptées à partir de 1, du haut et de la gauche). */
export function shelfName(shelf: { col: number; row: number }, columns: number, surface = false): string {
  if (surface) return "Dessus";
  return columns > 1 ? `Colonne ${shelf.col + 1}, étagère ${shelf.row + 1}` : `Étagère ${shelf.row + 1}`;
}

/** Place prise sur une étagère (mm), et ce qui dépasse en largeur ou en hauteur. */
export function shelfFill(
  shelf: { widthCm: number; heightCm: number },
  books: readonly { thicknessMm: number; heightCm: number }[],
): { usedMm: number; capacityMm: number; ratio: number; overflowMm: number; tooTall: number } {
  const usedMm = Math.round(books.reduce((sum, b) => sum + b.thicknessMm, 0));
  const capacityMm = Math.round(shelf.widthCm * 10);
  return {
    usedMm,
    capacityMm,
    ratio: capacityMm ? usedMm / capacityMm : 0,
    overflowMm: Math.max(0, usedMm - capacityMm),
    tooTall: books.filter((b) => b.heightCm > shelf.heightCm).length,
  };
}

// ── Proposition de rangement ─────────────────────────────────────────────

export type ShelvingShelf = {
  id: string;
  /** Ordre de lecture : meubles dans l'ordre donné, puis colonnes de gauche à droite, étagères du haut vers le bas. */
  furnitureOrder: number;
  col: number;
  row: number;
  widthCm: number;
  heightCm: number;
  genre: BookGenre | null;
};

export type ShelvingBook = {
  id: string;
  title: string;
  authors: readonly string[];
  genre: BookGenre | null;
  thicknessMm: number;
  heightCm: number;
  /** Étagère où il est déjà, dans cette maison. */
  shelfId: string | null;
};

export type ShelvingProposal = {
  placements: { bookId: string; shelfId: string; position: number }[];
  /** Genres posés sur des étagères qui n'en avaient pas. */
  labels: { shelfId: string; genre: BookGenre }[];
  unplaced: { bookId: string; reason: "no_room" | "too_tall" }[];
  /** Livres sans genre validé : ils sont rangés à la fin, dans les étagères libres. */
  withoutGenre: number;
};

const shelfOrder = (a: ShelvingShelf, b: ShelvingShelf) => a.furnitureOrder - b.furnitureOrder || a.col - b.col || a.row - b.row;

/**
 * Propose un rangement par genre (Alex valide avant que rien ne bouge) :
 * 1. chaque genre va d'abord sur les étagères qui portent déjà ce genre ;
 * 2. les genres qui n'en ont pas (ou plus de place) prennent les étagères
 *    libres suivantes, le plus gros genre d'abord, chaque genre commençant
 *    une nouvelle étagère ;
 * 3. dans un genre, l'ordre est celui de l'auteur (nom de famille), puis du titre ;
 * 4. un livre plus haut que l'étagère passe à la suivante du même genre ;
 *    sans place, il reste « à ranger », avec sa raison.
 * `keepPlaced` : les livres déjà rangés ne bougent pas et leur place est comptée.
 * `fixed` : ce qui reste toujours en place (les objets, lot 12B), compté de même ;
 * les livres proposés se posent après eux.
 */
export function proposeShelving(
  shelvesInput: readonly ShelvingShelf[],
  booksInput: readonly ShelvingBook[],
  options: { keepPlaced: boolean; fixed?: readonly { shelfId: string; widthMm: number }[] },
): ShelvingProposal {
  const shelves = [...shelvesInput].sort(shelfOrder);
  const free = new Map(shelves.map((s) => [s.id, s.widthCm * 10]));
  const next = new Map(shelves.map((s) => [s.id, 0]));
  const genreOf = new Map(shelves.map((s) => [s.id, s.genre]));
  // Lot 12B : les objets posés ne bougent jamais au pré-tri ; ils prennent leur place, et leur étagère n'est plus « libre ».
  for (const f of options.fixed ?? []) {
    if (!free.has(f.shelfId)) continue;
    free.set(f.shelfId, free.get(f.shelfId)! - f.widthMm);
    next.set(f.shelfId, next.get(f.shelfId)! + 1);
  }
  const kept = options.keepPlaced ? booksInput.filter((b) => b.shelfId && free.has(b.shelfId)) : [];
  for (const b of kept) {
    free.set(b.shelfId!, free.get(b.shelfId!)! - b.thicknessMm);
    next.set(b.shelfId!, next.get(b.shelfId!)! + 1);
  }
  const keptIds = new Set(kept.map((b) => b.id));
  const toPlace = booksInput.filter((b) => !keptIds.has(b.id));

  const groups = new Map<BookGenre | null, ShelvingBook[]>();
  for (const b of toPlace) groups.set(b.genre, [...(groups.get(b.genre) ?? []), b]);
  for (const list of groups.values())
    list.sort((a, b) => authorSortKey(a.authors).localeCompare(authorSortKey(b.authors), "fr") || a.title.localeCompare(b.title, "fr"));

  const proposal: ShelvingProposal = { placements: [], labels: [], unplaced: [], withoutGenre: groups.get(null)?.length ?? 0 };
  // Plus gros genre d'abord ; les livres sans genre à la fin.
  const order = [...groups.keys()]
    .filter((g): g is BookGenre => g !== null)
    .sort((a, b) => groups.get(b)!.length - groups.get(a)!.length || BOOK_GENRE_IDS.indexOf(a) - BOOK_GENRE_IDS.indexOf(b));

  const unlabeled = () => shelves.filter((s) => genreOf.get(s.id) === null && next.get(s.id) === 0);
  const place = (book: ShelvingBook, candidates: ShelvingShelf[]): "ok" | "no_room" | "too_tall" => {
    let tooTall = false;
    for (const s of candidates) {
      if (book.heightCm > s.heightCm) {
        tooTall = true;
        continue;
      }
      if (free.get(s.id)! < book.thicknessMm) continue;
      free.set(s.id, free.get(s.id)! - book.thicknessMm);
      const position = next.get(s.id)!;
      next.set(s.id, position + 1);
      proposal.placements.push({ bookId: book.id, shelfId: s.id, position });
      return "ok";
    }
    return tooTall ? "too_tall" : "no_room";
  };

  for (const genre of order) {
    const books = groups.get(genre)!;
    const own = shelves.filter((s) => genreOf.get(s.id) === genre);
    for (const book of books) {
      let result = place(book, own);
      if (result !== "ok") {
        // Plus de place pour ce genre : il prend l'étagère libre suivante, qui reçoit son nom.
        const fresh = unlabeled().find((s) => book.heightCm <= s.heightCm);
        if (fresh) {
          genreOf.set(fresh.id, genre);
          proposal.labels.push({ shelfId: fresh.id, genre });
          own.push(fresh);
          result = place(book, own);
        }
      }
      if (result !== "ok") proposal.unplaced.push({ bookId: book.id, reason: result });
    }
  }
  // Sans genre : dans ce qui reste de place sur les étagères sans genre.
  for (const book of groups.get(null) ?? []) {
    const result = place(
      book,
      shelves.filter((s) => genreOf.get(s.id) === null),
    );
    if (result !== "ok") proposal.unplaced.push({ bookId: book.id, reason: result });
  }
  return proposal;
}

/** Nouveau rang de chaque livre d'une étagère après avoir inséré (ou déplacé) `itemId` à `position`. */
export function reorder(ids: readonly string[], itemId: string, position: number | null): string[] {
  const rest = ids.filter((id) => id !== itemId);
  const at = position === null ? rest.length : Math.max(0, Math.min(position, rest.length));
  return [...rest.slice(0, at), itemId, ...rest.slice(at)];
}
