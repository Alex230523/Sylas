"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Gestes sur une transaction (lot 4) : choisir sa catégorie, accepter ou
 * écarter la proposition de Claude, annuler un classement qu'il a fait seul,
 * la marquer comme avance pour une entité. Tout part vers Actual par le
 * worker ; l'écran se rafraîchit tout de suite.
 */
export type CategoryChoice = { id: string; name: string; group: string; income: boolean };
type ContextOption = { id: string; label: string };

function groupsOf(categories: CategoryChoice[]): [string, CategoryChoice[]][] {
  const groups = new Map<string, CategoryChoice[]>();
  for (const c of categories) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
  return [...groups.entries()];
}

/** Choix de la catégorie : menu groupé comme dans Actual, puis « Classer ». */
export function CategoryForm({
  itemId,
  categories,
  value,
  title,
  compact = false,
}: {
  itemId: string;
  categories: CategoryChoice[];
  value: string | null;
  /** Titre de la transaction, pour nommer le menu quand il n'a pas d'étiquette visible. */
  title: string;
  compact?: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const select = (
    <select
      className="select"
      name="categorie"
      defaultValue={value ?? ""}
      aria-label={compact ? `Catégorie de « ${title} »` : undefined}
      required={compact}
      // Dans un tableau étroit (téléphone), le menu garde de quoi lire sa catégorie ; « Classer » passe dessous.
      style={compact ? { flex: "1 1 7rem", minWidth: "7rem" } : undefined}
    >
      <option value="">{compact ? "Choisir…" : "Aucune (à classer)"}</option>
      {groupsOf(categories).map(([group, list]) => (
        <optgroup key={group} label={group}>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
  return (
    <form
      className={compact ? "cluster" : "stack"}
      style={compact ? { gap: 6 } : undefined}
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api(`/api/finances/transactions/${itemId}/categorie`, {
              method: "PUT",
              body: { categoryId: String(data.get("categorie") ?? "") || null },
            }),
          compact ? "" : "Catégorie enregistrée : elle part vers Actual dans la minute.",
        );
      })}
    >
      {compact ? (
        select
      ) : (
        <label className="field">
          <span>Catégorie</span>
          {select}
        </label>
      )}
      <div>
        <button type="submit" className={compact ? "btn small" : "btn primary"} disabled={busy}>
          {compact ? "Classer" : "Enregistrer"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Proposition de Claude : « Accepter » la classe, « Écarter » la laisse à classer. */
export function SuggestionActions({ itemId, label }: { itemId: string; label: string }) {
  const { busy, error, run } = useAction();
  const decide = (decision: "accepter" | "ecarter") =>
    run(() => api(`/api/finances/transactions/${itemId}/proposition`, { body: { decision } }));
  return (
    <span className="cluster" style={{ gap: 6 }}>
      <button type="button" className="btn small" disabled={busy} onClick={() => void decide("accepter")}>
        Accepter<span className="sr"> « {label} »</span>
      </button>
      <button type="button" className="btn small" disabled={busy} onClick={() => void decide("ecarter")}>
        Écarter<span className="sr"> la proposition « {label} »</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Annule un classement fait seul par Claude : la transaction redevient « à classer ». */
export function UndoAutoButton({ itemId, title }: { itemId: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster" style={{ gap: 6 }}>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/finances/transactions/${itemId}/annuler`, { body: {} }))}
      >
        Annuler<span className="sr"> le classement de « {title} »</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Avance faite pour une entité : la tâche « Se faire rembourser » naît dans son contexte. */
export function AdvanceForm({ itemId, contexts, value }: { itemId: string; contexts: ContextOption[]; value: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const contextId = String(data.get("entite") ?? "") || null;
        await run(
          () => api(`/api/finances/transactions/${itemId}/avance`, { method: "PUT", body: { contextId } }),
          contextId ? "Avance notée : la tâche de remboursement est créée." : "Ce n'est plus une avance.",
        );
      })}
    >
      <label className="field">
        <span>Avancée pour</span>
        <select className="select" name="entite" defaultValue={value ?? ""}>
          <option value="">Personne (dépense à moi)</option>
          {contexts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
