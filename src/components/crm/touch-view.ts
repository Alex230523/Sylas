import type { Touch, TouchSuggestion } from "@/domains/crm/touch-rules";
import { localDate } from "@/lib/time";
import type { SuggestionView, TouchView } from "./touch-card";

/** Les dates deviennent des jours de Bruxelles avant de passer au navigateur. */
const day = (d: Date | null) => (d ? localDate(d) : null);
export const touchView = (t: Touch): TouchView => ({ ...t, lastExchange: day(t.lastExchange), lastEncounter: day(t.lastEncounter) });
export const suggestionView = (s: TouchSuggestion): SuggestionView => ({
  ...s,
  lastExchange: day(s.lastExchange),
  lastEncounter: day(s.lastEncounter),
});
