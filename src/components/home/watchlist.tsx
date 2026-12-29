"use client";

import { submitHandler } from "../forms";
import { formatDay } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** « À voir » : la liste d'envies de Streameo. Ajouter, cocher « vu », retirer. */
export type WatchlistRow = { id: string; title: string; kindLabel: string; note: string | null; plannedOn: string | null; seen: boolean };

export function Watchlist({ items, kinds, today }: { items: WatchlistRow[]; kinds: { id: string; label: string }[]; today: string }) {
  const { busy, error, notice, run } = useAction();
  const open = items.filter((i) => !i.seen);
  const seen = items.filter((i) => i.seen);
  // Case non contrôlée : elle bascule au clic ; la clé (état compris) la recrée après le rafraîchissement.
  const row = (item: WatchlistRow) => (
    <li key={`${item.id}-${item.seen}`} className="row" style={{ alignItems: "center" }}>
      <label className="toggle">
        <input
          type="checkbox"
          defaultChecked={item.seen}
          disabled={busy}
          aria-label={`Vu : ${item.title}`}
          onChange={(e) => void run(() => api(`/api/streameo/a-voir/${item.id}`, { method: "PATCH", body: { seen: e.target.checked } }))}
        />{" "}
        <span style={item.seen ? { textDecoration: "line-through" } : undefined}>
          {item.title}
          <span className="tiny muted">
            {" "}
            · {item.kindLabel}
            {item.plannedOn && ` · ${item.plannedOn < today ? "était prévu" : "prévu"} ${formatDay(item.plannedOn)}`}
            {item.note && ` · ${item.note}`}
          </span>
        </span>
      </label>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => void run(() => api(`/api/streameo/a-voir/${item.id}`, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> {item.title}</span>
      </button>
    </li>
  );
  return (
    <div className="stack">
      {open.length === 0 ? <p className="empty">Rien sur la liste pour l&apos;instant.</p> : <ul className="list">{open.map(row)}</ul>}
      {seen.length > 0 && (
        <>
          <p className="lbl tiny">Vus (7 derniers jours)</p>
          <ul className="list">{seen.map(row)}</ul>
        </>
      )}
      <details>
        <summary className="btn small">Ajouter à la liste</summary>
        <form
          className="cluster"
          style={{ alignItems: "flex-end", marginTop: 12 }}
          onSubmit={submitHandler(async (data, form) => {
            const ok = await run(() =>
              api("/api/streameo/a-voir", {
                body: {
                  title: String(data.get("title") ?? ""),
                  kind: String(data.get("kind") ?? "movie"),
                  note: String(data.get("note") ?? "") || null,
                  plannedOn: String(data.get("plannedOn") ?? "") || null,
                },
              }),
            );
            if (ok) form.reset();
          })}
        >
          <label className="field" style={{ flex: "1 1 220px" }}>
            <span>Titre à voir</span>
            <input className="input" name="title" required maxLength={200} autoComplete="off" />
          </label>
          <label className="field" style={{ flex: "0 1 130px" }}>
            <span>Genre</span>
            <select className="select" name="kind" defaultValue="movie">
              {kinds.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field" style={{ flex: "0 1 170px" }}>
            <span>Soir prévu (facultatif)</span>
            <input className="input" type="date" name="plannedOn" min={today} />
          </label>
          <label className="field" style={{ flex: "1 1 200px" }}>
            <span>Un mot (facultatif)</span>
            <input className="input" name="note" maxLength={200} placeholder="avant le voyage" />
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Ajouter
          </button>
        </form>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
