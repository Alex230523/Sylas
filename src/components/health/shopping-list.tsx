"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Liste de courses : ajouter, cocher, retirer, vider ce qui est coché. */
export type ShoppingRow = { id: string; label: string; quantity: string | null; addedBy: "owner" | "automation"; done: boolean };

export function ShoppingList({ items }: { items: ShoppingRow[] }) {
  const { busy, error, notice, run } = useAction();
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  // Case non contrôlée : elle bascule tout de suite au clic ; la clé (état compris) la recrée après le rafraîchissement.
  const row = (item: ShoppingRow) => (
    <li key={`${item.id}-${item.done}`} className="row" style={{ alignItems: "center" }}>
      <label className="toggle">
        <input
          type="checkbox"
          defaultChecked={item.done}
          disabled={busy}
          onChange={(e) => void run(() => api(`/api/shopping/${item.id}`, { method: "PATCH", body: { done: e.target.checked } }))}
        />{" "}
        <span style={item.done ? { textDecoration: "line-through" } : undefined}>
          {item.label}
          {item.quantity && <span className="tiny muted"> · {item.quantity}</span>}
          {item.addedBy === "automation" && <span className="tiny muted"> · ajouté par SYLAS (stock bas)</span>}
        </span>
      </label>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => void run(() => api(`/api/shopping/${item.id}`, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> {item.label}</span>
      </button>
    </li>
  );
  return (
    <div className="stack">
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        onSubmit={submitHandler(async (data, form) => {
          const ok = await run(() =>
            api("/api/shopping", {
              body: { label: String(data.get("label") ?? ""), quantity: String(data.get("quantity") ?? "") || null },
            }),
          );
          if (ok) form.reset();
        })}
      >
        <label className="field" style={{ flex: "1 1 220px" }}>
          <span>À acheter</span>
          <input className="input" name="label" required maxLength={200} autoComplete="off" />
        </label>
        <label className="field" style={{ flex: "0 1 140px" }}>
          <span>Quantité</span>
          <input className="input" name="quantity" maxLength={60} placeholder="2 boîtes" />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter
        </button>
      </form>
      <Feedback error={error} notice={notice} />
      {open.length === 0 ? <p className="empty">Rien à acheter.</p> : <ul className="list">{open.map(row)}</ul>}
      {done.length > 0 && (
        <>
          <p className="lbl tiny">Cochés (7 derniers jours)</p>
          <ul className="list">{done.map(row)}</ul>
          <div>
            <button
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() => void run(() => api("/api/shopping/clear", { body: {} }))}
            >
              Vider ce qui est coché
            </button>
          </div>
        </>
      )}
    </div>
  );
}
