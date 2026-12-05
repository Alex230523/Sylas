/**
 * Plan de déménagement (lot 12B, ADR 0040) : de « Chez moi » au Homestead,
 * carton par carton. Calcul pur : la page et les tests s'en servent tels quels.
 *
 * Règles :
 * - un carton ne mélange jamais deux destinations (un meuble du Homestead) :
 *   on le déballe devant le bon meuble ;
 * - dans un carton, l'ordre est celui de l'arrivée (étagère, puis rang), pour
 *   tout reposer sans réfléchir ;
 * - un carton de livres reçoit ~70 cm de dos (un carton « livres » de
 *   40 × 30 × 30 cm, livres à plat) ; au-delà, carton suivant ;
 * - un objet fragile part seul, dans un carton marqué « Fragile » ;
 * - un objet de plus de 50 cm de côté ne rentre pas dans un carton : il voyage
 *   tel quel ;
 * - un meuble qui est un objet de l'inventaire (la commode) se déplace lui-même ;
 * - ce qui n'a pas de place prévue au Homestead est listé à part.
 */

/** Dos cumulés d'un carton de livres, en millimètres. */
export const CARTON_CAPACITY_MM = 700;
/** Au-delà de ce côté, un objet ne rentre pas dans un carton. */
export const CARTON_MAX_SIDE_CM = 50;

export type MovingPlace = {
  furnitureId: string;
  furnitureName: string;
  roomName: string | null;
  /** « Colonne 2, étagère 3 », « Dessus ». */
  shelfLabel: string;
  /** Pour l'ordre : colonne, étagère, rang. */
  col: number;
  row: number;
  position: number;
};

export type MovingItem = {
  id: string;
  kind: "book" | "object";
  title: string;
  /** Épaisseur d'un livre, largeur d'un objet (mm). */
  widthMm: number;
  heightCm: number;
  depthCm: number | null;
  fragile: boolean;
  from: MovingPlace | null;
  to: MovingPlace | null;
};

export type MovingFurniture = { objectId: string; name: string; from: string | null; to: string | null };

export type Carton = {
  number: number;
  /** Meuble d'origine (« Bibliothèque du salon — Salon »), ou « Ailleurs chez moi ». */
  from: string;
  /** Meuble de destination au Homestead. */
  to: string;
  toFurnitureId: string;
  fragile: boolean;
  usedMm: number;
  items: { id: string; kind: "book" | "object"; title: string; place: string }[];
};

export type MovingPlan = {
  cartons: Carton[];
  /** Objets trop grands pour un carton : ils voyagent tels quels. */
  loose: { id: string; title: string; from: string; to: string; place: string }[];
  furniture: MovingFurniture[];
  /** Rangés chez moi, sans place prévue au Homestead. */
  noDestination: { id: string; kind: "book" | "object"; title: string; from: string }[];
  totals: { cartons: number; fragile: number; books: number; objects: number };
};

export const furnitureLabel = (p: Pick<MovingPlace, "furnitureName" | "roomName">) =>
  p.roomName ? `${p.furnitureName} — ${p.roomName}` : p.furnitureName;

const ELSEWHERE = "Ailleurs chez moi";

const byPlace = (a: MovingPlace, b: MovingPlace) => a.col - b.col || a.row - b.row || a.position - b.position;

/** Trop grand pour un carton. */
function oversized(item: MovingItem): boolean {
  if (item.kind === "book") return false;
  return item.widthMm / 10 > CARTON_MAX_SIDE_CM || item.heightCm > CARTON_MAX_SIDE_CM || (item.depthCm ?? 0) > CARTON_MAX_SIDE_CM;
}

export function movingPlan(items: readonly MovingItem[], furniture: readonly MovingFurniture[] = []): MovingPlan {
  const plan: MovingPlan = {
    cartons: [],
    loose: [],
    furniture: [...furniture].sort((a, b) => a.name.localeCompare(b.name, "fr")),
    noDestination: [],
    totals: { cartons: 0, fragile: 0, books: 0, objects: 0 },
  };
  for (const item of items) {
    if (!item.to) {
      if (item.from) plan.noDestination.push({ id: item.id, kind: item.kind, title: item.title, from: furnitureLabel(item.from) });
    }
  }
  plan.noDestination.sort((a, b) => a.from.localeCompare(b.from, "fr") || a.title.localeCompare(b.title, "fr"));

  const moving = items.filter((i): i is MovingItem & { to: MovingPlace } => i.to !== null);
  // Un groupe par trajet : meuble d'origine → meuble de destination.
  const groups = new Map<string, (MovingItem & { to: MovingPlace })[]>();
  for (const item of moving) {
    const key = `${item.from?.furnitureId ?? "-"}>${item.to.furnitureId}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  // Ordre des cartons : par destination (on déballe meuble par meuble), puis par origine.
  const ordered = [...groups.values()].sort((a, b) => {
    const ta = furnitureLabel(a[0]!.to);
    const tb = furnitureLabel(b[0]!.to);
    const fa = a[0]!.from ? furnitureLabel(a[0]!.from) : "~";
    const fb = b[0]!.from ? furnitureLabel(b[0]!.from) : "~";
    return ta.localeCompare(tb, "fr") || fa.localeCompare(fb, "fr");
  });

  for (const group of ordered) {
    group.sort((a, b) => byPlace(a.to, b.to));
    const from = group[0]!.from ? furnitureLabel(group[0]!.from) : ELSEWHERE;
    const to = furnitureLabel(group[0]!.to);
    let current: Carton | null = null;
    const open = (fragile: boolean): Carton => {
      const carton: Carton = { number: 0, from, to, toFurnitureId: group[0]!.to.furnitureId, fragile, usedMm: 0, items: [] };
      plan.cartons.push(carton);
      return carton;
    };
    for (const item of group) {
      if (item.kind === "book") plan.totals.books++;
      else plan.totals.objects++;
      const entry = { id: item.id, kind: item.kind, title: item.title, place: item.to.shelfLabel };
      if (oversized(item)) {
        plan.loose.push({ id: item.id, title: item.title, from, to, place: item.to.shelfLabel });
        continue;
      }
      if (item.fragile) {
        const carton = open(true);
        carton.items.push(entry);
        carton.usedMm = item.widthMm;
        continue;
      }
      if (!current || (current.items.length > 0 && current.usedMm + item.widthMm > CARTON_CAPACITY_MM)) current = open(false);
      current.items.push(entry);
      current.usedMm += item.widthMm;
    }
  }
  plan.cartons.forEach((c, i) => (c.number = i + 1));
  plan.totals.cartons = plan.cartons.length;
  plan.totals.fragile = plan.cartons.filter((c) => c.fragile).length;
  return plan;
}
