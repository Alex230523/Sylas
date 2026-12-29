"use client";

import { useMemo, useState } from "react";
import { parseQuickAdd, type QuickAddOption } from "@/domains/tasks/quick-add";
import { describeRecurrence } from "@/domains/tasks/recurrence-rules";
import { formatDay } from "../format";
import { sendOff } from "../effects";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Saisie rapide d'une tâche en français, avec aperçu de ce que SYLAS a
 * compris pendant la frappe (même analyse que le serveur : quick-add.ts).
 * `destination` : « inbox » (cockpit, à trier plus tard) ou « todo » (page Tâches).
 */
export function QuickAdd({
  today,
  contexts,
  categories,
  destination,
  label = "Nouvelle tâche",
  help = true,
}: {
  today: string;
  contexts: QuickAddOption[];
  categories: QuickAddOption[];
  destination: "inbox" | "todo";
  label?: string;
  /** Faux : pas de rappel de la syntaxe sous le champ vide (capture d'Aujourd'hui) ; l'aperçu de la saisie reste. */
  help?: boolean;
}) {
  const [text, setText] = useState("");
  // `writing` : on peut enchaîner les ajouts sans attendre la relecture de la page.
  const { writing: busy, error, notice, run } = useAction();
  const preview = useMemo(
    () => (text.trim() ? parseQuickAdd(text, { today, contexts, categories }) : null),
    [text, today, contexts, categories],
  );
  const contextLabel = contexts.find((c) => c.id === preview?.contextId)?.label;
  const categoryLabel = categories.find((c) => c.id === preview?.categoryId)?.label;
  const parts = preview
    ? [
        preview.dueOn ? `échéance ${formatDay(preview.dueOn)}${preview.dueTime ? ` ${preview.dueTime}` : ""}` : "",
        contextLabel ? `#${contextLabel}` : "",
        categoryLabel ? `@${categoryLabel}` : "",
        preview.importance && preview.importance !== 2
          ? `importance ${["", "basse", "normale", "haute", "critique"][preview.importance]}`
          : "",
        preview.estimateMinutes ? `~${preview.estimateMinutes} min` : "",
        preview.recurrence ? describeRecurrence(preview.recurrence) : "",
        // Un « #mot » resté dans le titre ne range rien : on le dit plutôt que de laisser croire qu'il a été compris.
        ...[...preview.title.matchAll(/(?:^|\s)#([\p{L}\d-]+)/gu)].map((m) => `#${m[1]} : casquette inconnue, gardé dans le titre`),
      ].filter(Boolean)
    : [];

  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (_data, form) => {
        // Le champ se vide au clic : on peut déjà taper la suivante. Un échec remet le texte (si rien n'a été retapé).
        const sent = text;
        setText("");
        const ok = await run(() => api("/api/tasks/quick", { body: { text: sent, destination } }), "Tâche ajoutée.");
        if (ok) sendOff(form.querySelector('button[type="submit"]'));
        else setText((now) => now || sent);
      })}
    >
      <div className="cluster" style={{ alignItems: "flex-end", flexWrap: "nowrap" }}>
        <label className="field" style={{ flex: 1 }}>
          <span>{label}</span>
          <input
            className="input"
            name="text"
            required
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Appeler le garage demain 9h #perso !haute"
            aria-describedby="quick-add-help"
            autoComplete="off"
          />
        </label>
        <button type="submit" className="btn primary" disabled={busy || !text.trim()}>
          Ajouter
        </button>
      </div>
      <p id="quick-add-help" className="tiny muted mono" aria-live="polite">
        {preview ? (
          <>
            « {preview.title} »{parts.length ? ` · ${parts.join(" · ")}` : ""}
          </>
        ) : help ? (
          "Dates (demain, lundi, 15/11), heures (14h), #contexte, @catégorie, !haute, ~30min, « tous les lundis »."
        ) : null}
      </p>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
