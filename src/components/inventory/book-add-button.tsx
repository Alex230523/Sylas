"use client";

import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { BookAdd, type Option } from "./forms";

/** Le « + » de Bibliothèque (30/12/2026) : l'ajout d'un livre (scan, ISBN ou à la main) dans une fenêtre. */
export function BookAddButton({ statuses, formats }: { statuses: Option[]; formats: Option[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span aria-hidden="true">+</span> Ajouter un livre
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Ajouter un livre"
        subtitle="Scanne le code-barres, tape l'ISBN, ou remplis à la main."
      >
        {open && <BookAdd statuses={statuses} formats={formats} />}
      </Dialog>
    </>
  );
}
