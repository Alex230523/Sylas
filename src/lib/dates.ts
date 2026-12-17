import { z } from "zod";
import { isLocalDate, MAX_YEAR, MIN_YEAR } from "./time";

/**
 * Une date saisie (AAAA-MM-JJ) qui existe, dans une année plausible. À
 * préférer à `z.iso.date()`, qui accepte l'an 0008 d'une faute de frappe.
 */
export const localDaySchema = z.string().refine(isLocalDate, `date invalide : format AAAA-MM-JJ, année entre ${MIN_YEAR} et ${MAX_YEAR}`);
