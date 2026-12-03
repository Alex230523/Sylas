import {
  CYCLES,
  DIFFICULTIES,
  ELEMENT_STATUSES,
  EXPOSURES,
  LISTING_STATUSES,
  PLANT_STATUSES,
  PRIORITIES,
  SPACE_STATUSES,
  USES,
  ZONES,
} from "@/domains/homestead/format";
import type { Option, PlantChoices, SpaceChoices } from "./forms";

/** Options des formulaires du Homestead, depuis les libellés du cœur (pas de liste écrite deux fois). */
const options = (labels: Record<string, string>): Option[] => Object.entries(labels).map(([id, label]) => ({ id, label }));

export const spaceChoices: SpaceChoices = {
  zones: Object.entries(ZONES).map(([id, z]) => ({ id, label: z.label })),
  statuses: options(SPACE_STATUSES),
  priorities: options(PRIORITIES),
};
export const elementStatuses = options(ELEMENT_STATUSES);
export const listingStatuses = options(LISTING_STATUSES);
export function plantChoices(spaces: Option[]): PlantChoices {
  return {
    cycles: options(CYCLES),
    difficulties: options(DIFFICULTIES),
    statuses: options(PLANT_STATUSES),
    exposures: options(EXPOSURES),
    uses: options(USES),
    spaces,
  };
}
