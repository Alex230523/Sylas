"use client";

import { useEffect, useState } from "react";
import { AISLES, groupByAisle, guessAisle, type AisleId } from "@/domains/health/shopping-aisles";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { useInstant } from "../use-instant";

/**
 * Liste de courses : ajouter, cocher, retirer, vider ce qui est coché. Les articles à acheter sont rangés
 * par rayon. En mode magasin, la même liste en grand : on coche d'un doigt, rien d'autre à l'écran.
 */
export type ShoppingRow = {
  id: string;
  label: string;
  quantity: string | null;
  addedBy: "owner" | "automation";
  done: boolean;
  aisle: AisleId;
  /** Coché pendant ces courses-ci (mode magasin : « dans le panier »). */
  inBasket: boolean;
};

/** Garde l'écran allumé tant que le mode magasin est ouvert, là où le navigateur le permet. */
function useScreenAwake(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = () => {
      // Refusé (batterie faible, onglet caché) : la liste marche quand même, l'écran s'éteint comme d'habitude.
      navigator.wakeLock.request("screen").then(
        (l) => {
          if (stopped) void l.release();
          else lock = l;
        },
        () => {},
      );
    };
    // Le verrou tombe quand l'onglet passe en arrière-plan : on le redemande au retour.
    const onVisible = () => {
      if (document.visibilityState === "visible") request();
    };
    request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [active]);
}

/** Un article tout juste ajouté, que le serveur n'a pas encore rendu : visible, mais pas encore cochable. */
const PENDING = "en-cours-";
const isPending = (item: ShoppingRow) => item.id.startsWith(PENDING);

export function ShoppingList({ items, store = false }: { items: ShoppingRow[]; store?: boolean }) {
  // `writing` : en magasin, on coche à la suite sans attendre la relecture de la page.
  const { writing: busy, busy: settling, error, notice, run } = useAction();
  useScreenAwake(store);
  // Réponse immédiate : un article ajouté apparaît, un article retiré disparaît ; le serveur confirme derrière.
  const added = useInstant<ShoppingRow>(items);
  const removed = useInstant<boolean>(items);
  const shown = [...items.filter((i) => !removed.value(i.id, false)), ...added.all()];
  const open = shown.filter((i) => !i.done);
  const done = shown.filter((i) => (store ? i.inBasket : i.done));
  const groups = groupByAisle(open);
  // Case non contrôlée : elle bascule tout de suite au clic ; la clé (état compris) la recrée après le rafraîchissement.
  const row = (item: ShoppingRow) => (
    <li
      key={`${item.id}-${item.done}`}
      className="row shop-row"
      style={{ alignItems: "center" }}
      data-pending={isPending(item) || undefined}
    >
      <label className="toggle">
        <input
          type="checkbox"
          defaultChecked={item.done}
          disabled={busy || isPending(item)}
          onChange={(e) => void run(() => api(`/api/shopping/${item.id}`, { method: "PATCH", body: { done: e.target.checked } }))}
        />{" "}
        <span style={item.done ? { textDecoration: "line-through" } : undefined}>
          {item.label}
          {item.quantity && <span className="tiny muted"> · {item.quantity}</span>}
          {item.addedBy === "automation" && <span className="tiny muted"> · ajouté par SYLAS (stock bas)</span>}
        </span>
      </label>
      {!store && (
        <button
          type="button"
          className="btn small danger"
          disabled={busy || isPending(item)}
          onClick={async () => {
            removed.choose(item.id, true);
            const ok = await run(() => api(`/api/shopping/${item.id}`, { method: "DELETE" }));
            if (!ok) removed.undo(item.id);
          }}
        >
          Retirer<span className="sr"> {item.label}</span>
        </button>
      )}
    </li>
  );
  const total = open.length + done.length;
  return (
    <div className="stack shopping" data-store={store || undefined}>
      {store ? (
        total > 0 && (
          <p className="shop-progress" role="status">
            <strong>
              {done.length} sur {total}
            </strong>{" "}
            dans le panier
            <progress value={done.length} max={total} aria-label="Articles dans le panier" />
          </p>
        )
      ) : (
        <form
          className="cluster"
          style={{ alignItems: "flex-end" }}
          onSubmit={submitHandler(async (data, form) => {
            const label = String(data.get("label") ?? "").trim();
            const quantity = String(data.get("quantity") ?? "") || null;
            const aisle = (String(data.get("aisle") ?? "") || null) as AisleId | null;
            // L'article apparaît et le formulaire se vide au clic ; un échec retire l'article et remet la saisie.
            const key = `${PENDING}${added.all().length}-${label}`;
            added.choose(key, {
              id: key,
              label,
              quantity,
              addedBy: "owner",
              done: false,
              aisle: aisle ?? guessAisle(label),
              inBasket: false,
            });
            form.reset();
            const ok = await run(() => api("/api/shopping", { body: { label, quantity, aisle } }));
            if (!ok) {
              added.undo(key);
              const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
              for (const [name, value] of [
                ["label", label],
                ["quantity", quantity ?? ""],
                ["aisle", aisle ?? ""],
              ] as const) {
                const input = field(name);
                if (input && !input.value) input.value = value;
              }
            }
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
          <label className="field" style={{ flex: "0 1 190px" }}>
            <span>Rayon</span>
            <select className="select" name="aisle" defaultValue="">
              <option value="">Deviné d&apos;après le nom</option>
              {AISLES.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Ajouter
          </button>
        </form>
      )}
      <Feedback error={error} notice={notice} />
      {open.length === 0 ? (
        <p className="empty">{store && done.length > 0 ? "Tout est dans le panier." : "Rien à acheter."}</p>
      ) : (
        groups.map((g) => (
          <section key={g.id} className="aisle" aria-labelledby={`rayon-${g.id}`}>
            <h3 id={`rayon-${g.id}`}>
              {g.label} <span className="muted">· {g.items.length}</span>
            </h3>
            <ul className="list">{g.items.map(row)}</ul>
          </section>
        ))
      )}
      {done.length > 0 && (
        <section className="aisle" aria-labelledby="rayon-coches">
          <h3 id="rayon-coches">{store ? "Dans le panier" : "Cochés (7 derniers jours)"}</h3>
          <ul className="list">{done.map(row)}</ul>
          {!store && (
            <div>
              <button
                type="button"
                className="btn small"
                disabled={settling}
                onClick={() => void run(() => api("/api/shopping/clear", { body: {} }))}
              >
                Vider ce qui est coché
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** « Souvent achetés » : un clic remet l'article sur la liste, dans le rayon où il était la dernière fois. */
export function FrequentShopping({ items }: { items: { label: string; aisle: AisleId | null }[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      <ul className="frequent-list">
        {items.map((item) => (
          <li key={item.label}>
            <button
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() =>
                void run(
                  () => api("/api/shopping", { body: { label: item.label, aisle: item.aisle } }),
                  `« ${item.label} » est sur la liste.`,
                )
              }
            >
              <span aria-hidden="true">+ </span>
              <span className="sr">Ajouter </span>
              {item.label}
            </button>
          </li>
        ))}
      </ul>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** « Copier la liste » : le texte part dans le presse-papiers de l'appareil, nulle part ailleurs. */
export function CopyShopping({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div>
        <button
          type="button"
          className="btn small"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setState("copied"),
              () => setState("failed"),
            )
          }
        >
          Copier la liste
        </button>
      </div>
      <p className="tiny muted" role="status" style={{ margin: 0 }}>
        {state === "copied" && "Liste copiée : colle-la où tu veux."}
        {state === "failed" && "Copie refusée par le navigateur : sélectionne la liste à la main."}
      </p>
    </div>
  );
}
