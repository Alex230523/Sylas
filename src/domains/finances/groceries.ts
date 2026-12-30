import type { Queryable } from "../../lib/db";
import { monthOf } from "./format";
import { monthBudget, personalBudgetIds } from "./overview";

/**
 * Budget des courses du mois, pour la page Courses (lecture seule).
 *
 * SYLAS ne tient pas de ticket de caisse : les dépenses viennent de la banque, par Actual. Le
 * budget des courses est donc celui des catégories de dépense d'Actual dont le nom parle de
 * courses ou d'alimentation. Sans catégorie de ce nom, pas de chiffre : rien n'est deviné.
 */
const GROCERY_WORDS = ["courses", "alimentation", "alimentaire", "supermarche", "epicerie", "nourriture"];

/** Vrai si un nom de catégorie désigne les courses (« Courses », « Alimentation », « Épicerie »…). */
export function isGroceryCategory(name: string): boolean {
  const words = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z]+/);
  return GROCERY_WORDS.some((word) => words.includes(word));
}

export type GroceryBudget = {
  /** Mois lu, AAAA-MM-01. */
  month: string;
  /** Noms des catégories additionnées, pour que le chiffre s'explique. */
  categories: string[];
  budgetedCents: number;
  /** Dépensé dans le mois, en positif. */
  spentCents: number;
  /** Reste disponible, report compris ; négatif = dépassement. */
  balanceCents: number;
};

/** Budget des courses du mois de `today` dans les budgets personnels ; `null` sans catégorie reconnue. */
export async function groceryBudget(db: Queryable, today: string): Promise<GroceryBudget | null> {
  const month = monthOf(today);
  const lines = (await Promise.all((await personalBudgetIds(db)).map((id) => monthBudget(db, id, month))))
    .flat()
    .filter((line) => !line.income && isGroceryCategory(line.name));
  if (lines.length === 0) return null;
  return {
    month,
    categories: [...new Set(lines.map((l) => l.name))],
    budgetedCents: lines.reduce((sum, l) => sum + l.budgetedCents, 0),
    spentCents: lines.reduce((sum, l) => sum - l.spentCents, 0),
    balanceCents: lines.reduce((sum, l) => sum + l.balanceCents, 0),
  };
}
