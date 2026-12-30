"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { AISLES, groupByAisle, guessAisle, parseShoppingEntry, type AisleId } from "@/domains/health/shopping-aisles";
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
  /** La liste (le magasin) où l'article est rangé ; `null` : « à ranger ». */
  listId: string | null;
};

export type ListOption = { id: string; name: string };

/** Comment la liste se lit : par magasin (les listes), par rayon, ou dans l'ordre d'ajout. */
type Sort = "magasin" | "rayon" | "ajout";
const SORTS: { id: Sort; label: string }[] = [
  { id: "magasin", label: "Par magasin" },
  { id: "rayon", label: "Par rayon" },
  { id: "ajout", label: "Ordre d'ajout" },
];

/** Le type de donnée d'un article qu'on glisse vers une liste. */
const DRAG_TYPE = "application/x-sylas-course";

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

/**
 * `lists` : les listes (magasins) où ranger un article. `target` : la liste où va un nouvel article
 * (`null` : « à ranger »). `mixed` : plusieurs listes sont à l'écran, on peut les trier par magasin.
 */
export function ShoppingList({
  items,
  store = false,
  lists = [],
  target = null,
  mixed = false,
  aisleOrder = [],
}: {
  items: ShoppingRow[];
  store?: boolean;
  lists?: ListOption[];
  target?: string | null;
  mixed?: boolean;
  /** L'ordre des rayons du magasin, quand une seule liste est à l'écran. */
  aisleOrder?: AisleId[];
}) {
  // Le tri choisi par Alex ; sans choix, par magasin quand plusieurs listes sont à l'écran, par rayon dans une seule.
  const [chosen, setSort] = useState<Sort | null>(null);
  const sort: Sort = mixed ? (chosen ?? "magasin") : "rayon";
  // `writing` : en magasin, on coche à la suite sans attendre la relecture de la page.
  const { writing: busy, busy: settling, error, notice, run } = useAction();
  useScreenAwake(store);
  // Réponse immédiate : un article ajouté apparaît, un article retiré disparaît ; le serveur confirme derrière.
  const added = useInstant<ShoppingRow>(items);
  const removed = useInstant<boolean>(items);
  const shown = [...items.filter((i) => !removed.value(i.id, false)), ...added.all()];
  const open = shown.filter((i) => !i.done);
  const done = shown.filter((i) => (store ? i.inBasket : i.done));
  // Dans un magasin, l'ordre des rayons ; sinon, ce qu'Alex a choisi.
  const byAisle = (rows: ShoppingRow[]) => groupByAisle(rows, aisleOrder).flatMap((g) => g.items);
  const groups: { id: string; label: string; items: ShoppingRow[] }[] =
    store || sort === "rayon"
      ? groupByAisle(open, aisleOrder)
      : sort === "ajout"
        ? [{ id: "tout", label: "Tout", items: open }]
        : [{ id: "a-ranger", label: "À ranger", items: byAisle(open.filter((i) => !lists.some((l) => l.id === i.listId))) }]
            .concat(lists.map((l) => ({ id: l.id, label: l.name, items: byAisle(open.filter((i) => i.listId === l.id)) })))
            .filter((g) => g.items.length > 0);
  // Case non contrôlée : elle bascule tout de suite au clic ; la clé (état compris) la recrée après le rafraîchissement.
  const row = (item: ShoppingRow) => (
    <li
      key={`${item.id}-${item.done}-${item.listId ?? ""}`}
      className="row shop-row"
      style={{ alignItems: "center" }}
      data-pending={isPending(item) || undefined}
      // Sur ordinateur, une ligne se glisse sur une liste (les pastilles au-dessus) ; le menu « Liste » fait la même chose partout.
      draggable={!store && lists.length > 0 && !item.done && !isPending(item)}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, item.id);
        e.dataTransfer.effectAllowed = "move";
      }}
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
      {!store && lists.length > 0 && !item.done && (
        <select
          className="select shop-move"
          aria-label={`Liste de ${item.label}`}
          defaultValue={item.listId ?? ""}
          disabled={busy || isPending(item)}
          onChange={(e) => {
            const listId = e.target.value || null;
            void run(() => api(`/api/shopping/${item.id}/liste`, { method: "PUT", body: { listId } }));
          }}
        >
          <option value="">À ranger</option>
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      )}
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
            const text = String(data.get("label") ?? "");
            const quantity = String(data.get("quantity") ?? "").trim() || null;
            const aisle = (String(data.get("aisle") ?? "") || null) as AisleId | null;
            // Un seul champ : « lait, 2 œufs, pain » fait trois articles. La quantité et le rayon précisés
            // dessous ne valent que pour un article seul ; à plusieurs, SYLAS lit la quantité et devine le rayon.
            const parsed = parseShoppingEntry(text);
            if (parsed.length === 0) return;
            const single = parsed.length === 1;
            const entries = parsed.map((entry) => ({
              label: entry.label,
              quantity: single ? (quantity ?? entry.quantity) : entry.quantity,
              aisle: single ? aisle : null,
            }));
            // Les articles apparaissent et le formulaire se vide au clic ; un échec les retire et remet la saisie.
            const keys = entries.map((entry, index) => `${PENDING}${added.all().length + index}-${entry.label}`);
            entries.forEach((entry, index) =>
              added.choose(keys[index]!, {
                id: keys[index]!,
                label: entry.label,
                quantity: entry.quantity,
                addedBy: "owner",
                done: false,
                aisle: entry.aisle ?? guessAisle(entry.label),
                inBasket: false,
                listId: target,
              }),
            );
            form.reset();
            // L'un après l'autre : la liste garde l'ordre de la saisie.
            let sent = 0;
            const ok = await run(async () => {
              for (const entry of entries) {
                await api("/api/shopping", { body: { ...entry, listId: target } });
                sent += 1;
              }
            });
            if (!ok) {
              keys.forEach((key) => added.undo(key));
              // Ce qui n'est pas parti revient dans le champ, pour ne pas le retaper.
              const left = entries.slice(sent).map((entry) => (entry.quantity ? `${entry.quantity} ${entry.label}` : entry.label));
              const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
              for (const [name, value] of [
                ["label", left.join(", ")],
                ["quantity", single ? (quantity ?? "") : ""],
                ["aisle", single ? (aisle ?? "") : ""],
              ] as const) {
                const input = field(name);
                if (input && !input.value) input.value = value;
              }
            }
          })}
        >
          <label className="field" style={{ flex: "1 1 260px" }}>
            <span>À acheter</span>
            <input className="input" name="label" required maxLength={2000} autoComplete="off" placeholder="lait, 2 œufs, pain…" />
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Ajouter
          </button>
          <details className="shop-more">
            <summary>Préciser la quantité ou le rayon</summary>
            <div className="cluster" style={{ alignItems: "flex-end" }}>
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
            </div>
            <p className="tiny muted" style={{ margin: 0 }}>
              Pour un seul article. À plusieurs, sépare par des virgules : « 2 œufs » donne la quantité, le rayon est deviné.
            </p>
          </details>
        </form>
      )}
      <Feedback error={error} notice={notice} />
      {!store && mixed && open.length > 0 && (
        <div className="segmented" role="group" aria-label="Trier la liste">
          {SORTS.map((option) => (
            <button key={option.id} type="button" aria-pressed={sort === option.id} onClick={() => setSort(option.id)}>
              {option.label}
            </button>
          ))}
        </div>
      )}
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

export type ListTab = {
  /** `undefined` : toutes les listes ; `null` : « à ranger » ; sinon l'identifiant d'une liste. */
  listId: string | null | undefined;
  name: string;
  href: string;
  count: number;
  current: boolean;
  /** Ce qui se lit sous le nom : la date du rendez-vous relié. */
  note?: string;
};

/**
 * Les listes en pastilles : « Tout », « À ranger », puis une par magasin. Un clic montre la liste ;
 * sur ordinateur, on y glisse une ligne pour la ranger. « Nouvelle liste » en crée une.
 */
export function ShoppingListTabs({ tabs }: { tabs: ListTab[] }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <nav className="shop-tabs" aria-label="Listes de courses">
        {tabs.map((tab) => {
          const droppable = tab.listId !== undefined;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className="chip"
              aria-current={tab.current ? "true" : undefined}
              data-drop={over === tab.href || undefined}
              onDragOver={(e) => {
                if (!droppable || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
                e.preventDefault();
                setOver(tab.href);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                const id = e.dataTransfer.getData(DRAG_TYPE);
                setOver(null);
                if (!droppable || !id) return;
                e.preventDefault();
                void run(() => api(`/api/shopping/${id}/liste`, { method: "PUT", body: { listId: tab.listId } }));
              }}
            >
              <span>
                {tab.name} <span className="muted">{tab.count}</span>
              </span>
              {tab.note && <span className="tiny muted">{tab.note}</span>}
            </Link>
          );
        })}
      </nav>
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        aria-label="Nouvelle liste"
        onSubmit={submitHandler(async (data, form) => {
          const name = String(data.get("name") ?? "").trim();
          const ok = await run(async () => {
            const { id } = await api<{ id: string }>("/api/shopping/listes", { body: { name } });
            router.push(`/courses?liste=${id}`);
          });
          if (ok) form.reset();
        })}
      >
        <label className="field" style={{ flex: "0 1 240px" }}>
          <span>Nouvelle liste (un magasin)</span>
          <input className="input" name="name" required maxLength={60} placeholder="Colruyt, Brico, Pharmacie…" autoComplete="off" />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          Créer la liste
        </button>
      </form>
      <Feedback error={error} />
    </div>
  );
}

/** Les réglages d'une liste : son nom, le rendez-vous de l'agenda relié, et sa suppression. */
export function ShoppingListSettings({
  id,
  name,
  eventId,
  events,
  aisles,
}: {
  id: string;
  name: string;
  eventId: string | null;
  events: { id: string; label: string }[];
  /** Tous les rayons, dans l'ordre de ce magasin. */
  aisles: AisleId[];
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 12 }}>
      <label className="field">
        <span>Rendez-vous relié</span>
        <select
          className="select"
          key={eventId ?? ""}
          defaultValue={eventId ?? ""}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.value || null;
            void run(
              () => api(`/api/shopping/listes/${id}`, { method: "PUT", body: { eventId: next } }),
              next ? "Liste reliée au rendez-vous." : "Lien retiré.",
            );
          }}
        >
          <option value="">Aucun</option>
          {events.map((event) => (
            <option key={event.id} value={event.id}>
              {event.label}
            </option>
          ))}
        </select>
      </label>
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        aria-label="Renommer la liste"
        onSubmit={submitHandler(async (data) => {
          await run(
            () => api(`/api/shopping/listes/${id}`, { method: "PATCH", body: { name: String(data.get("name") ?? "").trim() } }),
            "Renommée.",
          );
        })}
      >
        <label className="field" style={{ flex: "1 1 160px" }}>
          <span>Nom</span>
          <input className="input" name="name" required maxLength={60} defaultValue={name} key={name} />
        </label>
        <button type="submit" className="btn small" disabled={busy}>
          Renommer
        </button>
      </form>
      <details className="shop-more">
        <summary>Ordre des rayons dans ce magasin</summary>
        <p className="tiny muted" style={{ marginTop: 0 }}>
          Mets les rayons dans l&apos;ordre où tu les traverses : la liste suivra, ici et en mode magasin.
        </p>
        <ol className="list" style={{ gap: 4 }}>
          {aisles.map((aisleId, index) => {
            const label = AISLES.find((a) => a.id === aisleId)!.label;
            const move = (to: number) => {
              const next = [...aisles];
              next.splice(to, 0, ...next.splice(index, 1));
              void run(() => api(`/api/shopping/listes/${id}/rayons`, { method: "PUT", body: { aisles: next } }));
            };
            return (
              <li key={aisleId} className="row" style={{ alignItems: "center" }}>
                <span>{label}</span>
                <span className="cluster" style={{ gap: 4, flexWrap: "nowrap" }}>
                  <button type="button" className="btn small" disabled={busy || index === 0} onClick={() => move(index - 1)}>
                    <span aria-hidden="true">↑</span>
                    <span className="sr">Monter {label}</span>
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy || index === aisles.length - 1}
                    onClick={() => move(index + 1)}
                  >
                    <span aria-hidden="true">↓</span>
                    <span className="sr">Descendre {label}</span>
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            void run(() => api(`/api/shopping/listes/${id}/rayons`, { method: "PUT", body: { aisles: [] } }), "Ordre habituel remis.")
          }
        >
          Remettre l&apos;ordre habituel
        </button>
      </details>
      <div>
        <button
          type="button"
          className="btn small danger"
          disabled={busy}
          onClick={() => {
            if (!window.confirm(`Supprimer la liste « ${name} » ? Ses articles retournent dans « À ranger ».`)) return;
            void run(async () => {
              await api(`/api/shopping/listes/${id}`, { method: "DELETE" });
              router.push("/courses");
            });
          }}
        >
          Supprimer la liste
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/**
 * Fin des courses (ADR 0080) : ce qui est dans le panier, ce qui n'a pas été trouvé, et un bouton
 * « Ranger ». Ranger retire du panier ce qui est pris ; ce qui n'a pas été trouvé reste sur la liste.
 * Un article coché « objet » est aussi ajouté aux objets de l'inventaire, à la date du jour.
 */
export function FinishShopping({
  basket,
  left,
  scope,
  back,
  today,
}: {
  /** `consumable` : la ligne vient d'un consommable sous son seuil ; l'acheter le remet en stock. */
  basket: { id: string; label: string; quantity: string | null; consumable: boolean }[];
  left: { id: string; label: string }[];
  /** La liste concernée (`a-ranger` ou son identifiant) ; absente : toutes. */
  scope?: string;
  /** Où revenir une fois rangé. */
  back: string;
  today: string;
}) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [objects, setObjects] = useState<string[]>([]);
  // Combien d'unités remettre en stock, par consommable : le nombre écrit sur la ligne (« 3 »), sinon 1.
  const [bought, setBought] = useState<Record<string, number>>({});
  const countOf = (item: { id: string; quantity: string | null }) =>
    bought[item.id] ?? Math.max(1, Math.min(1000, parseInt(item.quantity ?? "", 10) || 1));
  const stocked = basket.filter((item) => item.consumable);
  return (
    <div className="stack">
      {basket.length === 0 ? (
        <p className="empty">Rien dans le panier : coche d&apos;abord ce que tu as pris.</p>
      ) : (
        <ul className="list" style={{ gap: 4 }}>
          {basket.map((item) => (
            <li key={item.id} className="row shop-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
              <span>
                {item.label}
                {item.quantity && <span className="tiny muted"> · {item.quantity}</span>}
              </span>
              {item.consumable ? (
                <label className="cluster" style={{ gap: 8, minHeight: 44, alignItems: "center" }}>
                  <span className="tiny">
                    Remis en stock<span className="sr"> : {item.label}</span>
                  </span>
                  <input
                    className="input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={1000}
                    style={{ width: 88 }}
                    value={countOf(item)}
                    disabled={busy}
                    onChange={(e) =>
                      setBought((all) => ({ ...all, [item.id]: Math.max(1, Math.min(1000, Math.round(Number(e.target.value)) || 1)) }))
                    }
                  />
                </label>
              ) : (
                <label className="toggle" style={{ minHeight: 44 }}>
                  <input
                    type="checkbox"
                    checked={objects.includes(item.id)}
                    disabled={busy}
                    onChange={(e) => setObjects((ids) => (e.target.checked ? [...ids, item.id] : ids.filter((id) => id !== item.id)))}
                  />{" "}
                  <span className="tiny">
                    C&apos;est un objet à garder<span className="sr"> : {item.label}</span>
                  </span>
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
      {left.length > 0 && (
        <p className="tiny muted" style={{ margin: 0 }}>
          Pas trouvé ({left.length}) : {left.map((item) => item.label).join(", ")}. {left.length > 1 ? "Ils restent" : "Il reste"} sur la
          liste pour la prochaine fois.
        </p>
      )}
      <Feedback error={error} />
      <div className="cluster">
        <button
          type="button"
          className="btn primary"
          disabled={busy || basket.length === 0}
          onClick={() =>
            void run(async () => {
              // Les objets d'abord : si l'un échoue, le panier n'est pas vidé et rien n'est perdu.
              for (const item of basket.filter((b) => objects.includes(b.id))) {
                await api("/api/inventaire/objets", { body: { name: item.label, purchasedOn: today } });
              }
              await api("/api/shopping/clear", {
                body: { ...(scope ? { list: scope } : {}), restock: stocked.map((item) => ({ id: item.id, count: countOf(item) })) },
              });
              router.push(back);
            })
          }
        >
          Ranger
        </button>
        <Link className="btn" href={back}>
          Pas maintenant
        </Link>
      </div>
      {stocked.length > 0 && (
        <p className="tiny muted" style={{ margin: 0 }}>
          {stocked.length > 1 ? `${stocked.length} consommables remontent` : "1 consommable remonte"} en stock dans l&apos;inventaire, du
          nombre indiqué.
        </p>
      )}
      {objects.length > 0 && (
        <p className="tiny muted" style={{ margin: 0 }}>
          {objects.length} article{objects.length > 1 ? "s seront ajoutés" : " sera ajouté"} aux objets de l&apos;inventaire, acheté
          {objects.length > 1 ? "s" : ""} aujourd&apos;hui. Tu complèteras la fiche là-bas (prix, garantie, photo).
        </p>
      )}
    </div>
  );
}
