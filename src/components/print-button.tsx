"use client";

/** Ouvre la fenêtre d'impression du navigateur (impression papier ou « Enregistrer en PDF »). */
export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" className="btn small" onClick={() => window.print()}>
      {label}
    </button>
  );
}
