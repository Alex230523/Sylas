"use client";

import Link from "@/components/link";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Plan unique 39 : relier un matériel à l'objet de l'inventaire qu'il est.
 * Rien n'est recopié : le matériel garde son compteur, l'objet sa fiche.
 */
export function InventoryLink({
  equipmentId,
  equipmentName,
  current,
  choices,
}: {
  equipmentId: string;
  equipmentName: string;
  current: { itemId: string; title: string; archived: boolean } | null;
  choices: { itemId: string; title: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  const save = (inventoryItemId: string | null) =>
    run(
      () => api(`/api/sport/materiel/${equipmentId}/inventaire`, { method: "PUT", body: { inventoryItemId } }),
      inventoryItemId ? "Relié à l'inventaire." : "Détaché de l'inventaire.",
    );
  return (
    <div className="stack" style={{ gap: 6 }}>
      {current ? (
        <p className="tiny coverage-note" style={{ margin: 0 }}>
          Dans l&apos;inventaire : <Link href={`/inventaire/objets/${current.itemId}`}>{current.title}</Link>
          {current.archived ? " (objet retiré de l'inventaire ; le kilométrage reste ici)" : ""}{" "}
          <button type="button" className="btn small" disabled={busy} onClick={() => void save(null)}>
            Détacher<span className="sr"> {equipmentName} de l&apos;inventaire</span>
          </button>
        </p>
      ) : choices.length ? (
        <form
          className="cluster"
          onSubmit={submitHandler(async (data) => {
            const value = String(data.get("object") ?? "");
            if (value) await save(value);
          })}
        >
          <label className="field">
            <span>Objet de l&apos;inventaire</span>
            <select className="select" name="object" defaultValue="">
              <option value="">Choisir…</option>
              {choices.map((c) => (
                <option key={c.itemId} value={c.itemId}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn small" disabled={busy}>
            Relier<span className="sr"> {equipmentName}</span>
          </button>
        </form>
      ) : (
        <p className="tiny muted" style={{ margin: 0 }}>
          Aucun objet libre dans l&apos;inventaire : ajoute-le dans <Link href="/inventaire/objets">Inventaire › Inventaire</Link> pour le
          relier.
        </p>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
