"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Catégories des objets (lot 12B, ADR 0040) : deux niveaux qu'Alex modifie.
 * Ajouter une catégorie ou une sous-catégorie, renommer, monter ou descendre,
 * retirer (les objets ne sont jamais perdus : ils remontent d'un niveau, ou
 * vont dans « Autre »).
 */
export type CategoryNode = { id: string; name: string; code: string | null; count: number; children: CategoryNode[] };

export function CategoryManager({ tree }: { tree: CategoryNode[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 12 }}>
      <Feedback error={error} notice={notice} />
      <ul className="list category-tree" style={{ gap: 10 }}>
        {tree.map((top, i) => (
          <li key={top.id} className="stack" style={{ gap: 6 }}>
            <CategoryRow node={top} siblings={tree} index={i} busy={busy} run={run} />
            {top.children.length > 0 && (
              <ul className="list category-children" style={{ gap: 6 }} aria-label={`Sous-catégories de ${top.name}`}>
                {top.children.map((child, j) => (
                  <li key={child.id}>
                    <CategoryRow node={child} siblings={top.children} index={j} busy={busy} run={run} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <form
        className="form-grid"
        onSubmit={submitHandler(async (data, form) => {
          const name = String(data.get("name") ?? "").trim();
          const parentId = String(data.get("parentId") ?? "") || null;
          if (!name) return;
          if (await run(() => api("/api/inventaire/categories", { body: { name, parentId } }), "Catégorie ajoutée.")) form.reset();
        })}
      >
        <label className="field">
          <span>Nouvelle catégorie</span>
          <input className="input" name="name" required maxLength={60} placeholder="Horlogerie" />
        </label>
        <label className="field">
          <span>Dans</span>
          <select className="select" name="parentId" defaultValue="">
            <option value="">— (premier niveau)</option>
            {tree.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <div>
          <button type="submit" className="btn small" disabled={busy}>
            Ajouter la catégorie
          </button>
        </div>
      </form>
    </div>
  );
}

type Run = ReturnType<typeof useAction>["run"];

function CategoryRow({
  node,
  siblings,
  index,
  busy,
  run,
}: {
  node: CategoryNode;
  siblings: CategoryNode[];
  index: number;
  busy: boolean;
  run: Run;
}) {
  const path = `/api/inventaire/categories/${node.id}`;
  // Monter ou descendre : on échange la place avec la voisine (les positions sont réécrites dans l'ordre affiché).
  const swap = async (to: number) => {
    const order = siblings.map((s) => s.id);
    const [moved] = order.splice(index, 1);
    order.splice(to, 0, moved!);
    await run(async () => {
      for (const [position, id] of order.entries())
        await api(`/api/inventaire/categories/${id}`, { method: "PATCH", body: { position: position + 1 } });
    });
  };
  return (
    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
      <form
        className="cluster"
        style={{ gap: 6, flex: "1 1 220px" }}
        onSubmit={submitHandler(async (data) => {
          const name = String(data.get("name") ?? "").trim();
          if (name && name !== node.name) await run(() => api(path, { method: "PATCH", body: { name } }), "Catégorie renommée.");
        })}
      >
        <input
          key={node.name}
          className="input"
          name="name"
          defaultValue={node.name}
          maxLength={60}
          aria-label={`Nom de ${node.name}`}
          required
        />
        <span className="tiny muted mono">
          {node.count} objet{node.count > 1 ? "s" : ""}
        </span>
        <button type="submit" className="btn small" disabled={busy}>
          Renommer<span className="sr"> : {node.name}</span>
        </button>
      </form>
      <span className="cluster" style={{ gap: 4 }}>
        <button type="button" className="btn small" disabled={busy || index === 0} onClick={() => void swap(index - 1)}>
          ↑<span className="sr"> Monter {node.name}</span>
        </button>
        <button type="button" className="btn small" disabled={busy || index === siblings.length - 1} onClick={() => void swap(index + 1)}>
          ↓<span className="sr"> Descendre {node.name}</span>
        </button>
        {node.code !== "autre" && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(path, { method: "DELETE" }), `« ${node.name} » retirée ; ses objets sont gardés.`)}
          >
            Retirer<span className="sr"> : {node.name}</span>
          </button>
        )}
      </span>
    </div>
  );
}
