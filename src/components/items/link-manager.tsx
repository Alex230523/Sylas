"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../use-api";

/**
 * Liens d'un élément : liste dans les deux sens, ajout par recherche,
 * retrait. Démonstration des « liens universels » du socle : au lot 1, une
 * tâche sera reliée ainsi à l'événement qu'elle prépare.
 */
type LinkRow = { linkId: string; label: string; item: { id: string; title: string; kind: string; archived: boolean } };
type Result = { id: string; title: string; kindLabel: string };

export function LinkManager({
  itemId,
  links,
  relations,
}: {
  itemId: string;
  links: LinkRow[];
  relations: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [relation, setRelation] = useState(relations[0]?.id ?? "related");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const searching = query.trim().length >= 2;
  const shownResults = searching ? results : [];

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal, cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data: { results: Result[] }) => setResults(data.results.filter((r) => r.id !== itemId)))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, itemId]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      setQuery("");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      {links.length === 0 ? (
        <p className="empty">Aucun lien pour l&apos;instant.</p>
      ) : (
        <ul className="list">
          {links.map((l) => (
            <li key={l.linkId} className="row">
              <span>
                <span className="chip">{l.label}</span> <Link href={`/elements/${l.item.id}`}>{l.item.title}</Link>
                {l.item.archived && <span className="muted tiny"> (archivé)</span>}
              </span>
              <button
                type="button"
                className="btn small danger"
                disabled={busy}
                onClick={() => run(() => api(`/api/links/${l.linkId}`, { method: "DELETE" }))}
              >
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
      <hr className="divider" />
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        <label className="field" style={{ flex: "1 1 220px" }}>
          <span>Relier à…</span>
          <input
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un élément"
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>Nature du lien</span>
          <select className="select" value={relation} onChange={(e) => setRelation(e.target.value)}>
            {relations.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shownResults.length > 0 && (
        <ul className="list" aria-label="Éléments à relier">
          {shownResults.map((r) => (
            <li key={r.id} className="row">
              <span>
                {r.title} <span className="chip">{r.kindLabel}</span>
              </span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => run(() => api(`/api/items/${itemId}/links`, { body: { toItemId: r.id, relation } }))}
              >
                Relier
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
    </div>
  );
}
