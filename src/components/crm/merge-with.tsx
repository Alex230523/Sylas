"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dialog } from "../dialog";
import { NodePicker, type PickedNode } from "./node-picker";

/**
 * « Fusionner avec… » (2 janvier 2027) : choisir soi-même la seconde fiche, même quand SYLAS n'a vu aucun doublon.
 * Rien n'est fusionné ici : le choix ouvre le comparatif, où la fusion se valide.
 */
export function MergeWithButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState<PickedNode | null>(null);
  return (
    <>
      <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Fusionner avec…
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Fusionner avec une autre fiche" subtitle={name}>
        <div className="stack">
          <NodePicker
            label="L'autre fiche de la même personne"
            value={other}
            onChange={setOther}
            organizations={false}
            mentions={false}
            exclude={id}
          />
          <p className="tiny muted">Tu verras la fiche complète avant de valider. Rien n&apos;est fusionné ici.</p>
          <div>
            <button
              type="button"
              className="btn primary"
              disabled={!other}
              onClick={() => other && router.push(`/contacts/doublons?a=${id}&b=${other.id}#comparer`)}
            >
              Comparer les deux fiches
            </button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
