"use client";

import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { WishForm, type Option, type WishDraft } from "./forms";

/** Le « + » de la wishlist (30/12/2026) : l'ajout d'une envie dans une fenêtre, comme pour les livres. */
export function WishAddButton({ priorities, known }: { priorities: Option[]; known: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span aria-hidden="true">+</span> Ajouter une envie
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Ajouter une envie">
        {open && <WishForm priorities={priorities} known={known} />}
      </Dialog>
    </>
  );
}

/** « Modifier » sur une carte : la même fiche, remplie ; elle se ferme une fois enregistrée. */
export function WishEditButton({ wish, priorities, known }: { wish: WishDraft; priorities: Option[]; known: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn small" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Modifier<span className="sr"> : {wish.name}</span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Modifier l'envie" subtitle={wish.name}>
        {open && <WishForm wish={wish} priorities={priorities} known={known} onDone={() => setOpen(false)} />}
      </Dialog>
    </>
  );
}
