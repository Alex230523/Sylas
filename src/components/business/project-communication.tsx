"use client";

import { useState, type ReactNode } from "react";

/** L'onglet Communication d'un projet (V7 MSG5, étape 15B) : mails, discussions et groupes, ensemble ou un seul à la fois. */
export function ProjectCommunication({ parts }: { parts: { id: string; label: string; count: number; content: ReactNode }[] }) {
  const [shown, setShown] = useState("tout");
  return (
    <>
      {parts.length > 1 && (
        <div role="group" aria-label="Montrer" className="segmented">
          {[{ id: "tout", label: "Tout", count: null }, ...parts].map((p) => (
            <button key={p.id} type="button" aria-pressed={shown === p.id} onClick={() => setShown(p.id)}>
              {p.label}
              {p.count !== null && ` ${p.count}`}
            </button>
          ))}
        </div>
      )}
      {parts.map((p) => (
        <div key={p.id} className="pw-part" hidden={shown !== "tout" && shown !== p.id}>
          {p.content}
        </div>
      ))}
    </>
  );
}
