"use client";

import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Consommables (30/12/2026) : « J'en entame un » retire 1, « Racheté » en ajoute, et la fiche (nom, stock, seuil
 * d'alerte, rangement) s'ouvre dans une fenêtre, pour ajouter comme pour modifier.
 */
export type ConsumableDraft = {
  id: string;
  name: string;
  quantity: number;
  alertAt: number | null;
  unit: string | null;
  place: string | null;
  notes: string | null;
};

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const whole = (value: FormDataEntryValue | null) => (text(value) === "" ? null : Number(text(value)));

function ConsumableForm({ consumable, onDone }: { consumable?: ConsumableDraft; onDone?: () => void }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: text(data.get("name")),
          quantity: whole(data.get("quantity")) ?? 0,
          alertAt: whole(data.get("alertAt")),
          unit: text(data.get("unit")) || null,
          place: text(data.get("place")) || null,
          notes: text(data.get("notes")) || null,
        };
        const ok = await run(
          () =>
            consumable
              ? api(`/api/inventaire/consommables/${consumable.id}`, { method: "PATCH", body })
              : api("/api/inventaire/consommables", { body }),
          consumable ? "Consommable enregistré." : "Consommable ajouté.",
        );
        if (ok && !consumable) form.reset();
        if (ok) onDone?.();
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Consommable</span>
        <input
          className="input"
          name="name"
          required
          maxLength={200}
          defaultValue={consumable?.name}
          placeholder="Têtes de brosse à dents"
        />
      </label>
      <label className="field">
        <span>Il en reste</span>
        <input
          className="input"
          name="quantity"
          type="number"
          inputMode="numeric"
          min={0}
          max={100000}
          required
          defaultValue={consumable?.quantity ?? 1}
        />
      </label>
      <label className="field">
        <span>Me prévenir quand il en reste (vide : jamais)</span>
        <input
          className="input"
          name="alertAt"
          type="number"
          inputMode="numeric"
          min={0}
          max={1000}
          defaultValue={consumable ? (consumable.alertAt ?? "") : 2}
        />
      </label>
      <label className="field">
        <span>Compté en (facultatif)</span>
        <input className="input" name="unit" maxLength={40} defaultValue={consumable?.unit ?? ""} placeholder="flacon, boîte, pièce" />
      </label>
      <label className="field">
        <span>Rangé où (facultatif)</span>
        <input className="input" name="place" maxLength={100} defaultValue={consumable?.place ?? ""} placeholder="Salle de bain" />
      </label>
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Notes (facultatif)</span>
        <textarea className="input" name="notes" rows={2} maxLength={2000} defaultValue={consumable?.notes ?? ""} />
      </label>
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {consumable ? "Enregistrer le consommable" : "Ajouter le consommable"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function ConsumableAddButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span aria-hidden="true">+</span> Ajouter un consommable
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Ajouter un consommable"
        subtitle="Ce que tu rachètes quand il n'en reste presque plus."
      >
        {open && <ConsumableForm />}
      </Dialog>
    </>
  );
}

export function ConsumableEditButton({ consumable }: { consumable: ConsumableDraft }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn small" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Modifier<span className="sr"> : {consumable.name}</span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Modifier le consommable" subtitle={consumable.name}>
        {open && <ConsumableForm consumable={consumable} onDone={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}

/** Les deux gestes du quotidien. « J'en entame un » est éteint à zéro : on ne retire pas ce qu'on n'a plus. */
export function ConsumableMoves({ id, name, quantity }: { id: string; name: string; quantity: number }) {
  const { busy, error, run } = useAction();
  const move = (delta: number) => run(() => api(`/api/inventaire/consommables/${id}/mouvement`, { body: { delta } }));
  return (
    <>
      <button type="button" className="btn small primary" disabled={busy || quantity === 0} onClick={() => void move(-1)}>
        J&apos;en entame un<span className="sr"> : {name}</span>
      </button>
      <button type="button" className="btn small" disabled={busy} onClick={() => void move(1)}>
        Racheté : +1<span className="sr"> : {name}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
