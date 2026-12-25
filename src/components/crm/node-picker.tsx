"use client";

import { useEffect, useState } from "react";
import { api } from "../use-api";

export type PickedNode = { id: string; kind: "me" | "person" | "mention" | "organization"; label: string };
const KIND = { me: "", person: "", mention: " · mention sans fiche", organization: " · organisation" } as const;

/** Chercher et choisir une fiche, une mention ou une organisation par son nom. */
export function NodePicker({
  label,
  value,
  onChange,
  organizations = true,
  mentions = true,
  exclude,
  onText,
  placeholder = "Rechercher un nom",
}: {
  label: string;
  value: PickedNode | null;
  onChange: (node: PickedNode | null) => void;
  organizations?: boolean;
  mentions?: boolean;
  exclude?: string;
  /** Le texte tapé, quand un simple libellé suffit (proche sans coordonnées). */
  onText?: (text: string) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; nodes: PickedNode[] }>({ q: "", nodes: [] });
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2 || value) return;
    let current = true;
    const timer = setTimeout(() => {
      api<{ nodes: PickedNode[] }>(`/api/contacts/reseau/noeuds?q=${encodeURIComponent(q)}${organizations ? "" : "&organisations=non"}`)
        .then((data) => current && setFound({ q, nodes: data.nodes }))
        .catch(() => {});
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, value, organizations]);

  const results =
    !value && q.length >= 2 && found.q === q ? found.nodes.filter((n) => n.id !== exclude && (mentions || n.kind !== "mention")) : [];
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label className="field">
        <span>{label}</span>
        <input
          className="input"
          value={value ? value.label : query}
          placeholder={placeholder}
          autoComplete="off"
          maxLength={120}
          onChange={(e) => {
            onChange(null);
            setQuery(e.target.value);
            onText?.(e.target.value);
          }}
        />
      </label>
      {results.length > 0 && (
        <ul className="list" aria-label={`Résultats : ${label}`}>
          {results.map((n) => (
            <li key={n.id} className="row">
              <span>
                {n.label}
                <span className="tiny muted">{KIND[n.kind]}</span>
              </span>
              <button type="button" className="btn small" onClick={() => onChange(n)}>
                Choisir<span className="sr"> {n.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
