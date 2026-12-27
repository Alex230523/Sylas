"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Notes (lot 7) : nouvelle note (vide ou depuis un modèle), recherche par
 * mots ou par le sens, actions sur une note, note de réunion, citations.
 */
const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();

export type TemplateOption = { id: string; label: string };

export function NewNote({
  templates,
  isTemplate = false,
  contexts = [],
  defaultContextId = null,
}: {
  templates: TemplateOption[];
  isTemplate?: boolean;
  /** Casquettes et projets : la note se range tout de suite dans le bon (17 décembre). */
  contexts?: TemplateOption[];
  defaultContextId?: string | null;
}) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      onSubmit={submitHandler(async (data) => {
        const template = text(data.get("template")) || null;
        const contextId = text(data.get("contextId")) || null;
        await run(async () => {
          const { id } = await api<{ id: string }>("/api/notes", {
            body: { template, isTemplate, contextId, ...(isTemplate ? { title: "Nouveau modèle" } : {}) },
          });
          router.push(`/notes/${id}`);
        });
      })}
    >
      {!isTemplate && (
        <label className="field">
          <span>Modèle</span>
          <select className="select" name="template" defaultValue="">
            <option value="">Note vide</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {!isTemplate && contexts.length > 0 && (
        <label className="field">
          <span>Projet</span>
          <select className="select" name="contextId" defaultValue={defaultContextId ?? ""}>
            <option value="">Aucun</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="submit" className="btn primary" disabled={busy}>
        {isTemplate ? "Nouveau modèle" : "Nouvelle note"}
      </button>
      <Feedback error={error} />
    </form>
  );
}

type Hit = { id: string; title: string; snippet: string; score: number; category: string | null };

/** Recherche par mots (la liste se filtre) ou par le sens (service local d'empreintes). */
export function NoteSearch({ q, semanticAvailable }: { q: string; semanticAvailable: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"mots" | "sens">("mots");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const { busy, error, run } = useAction();
  return (
    <div className="stack">
      <form
        className="cluster"
        role="search"
        onSubmit={submitHandler(async (data) => {
          const query = text(data.get("q"));
          if (mode === "mots") {
            setHits(null);
            router.push(query ? `/notes?q=${encodeURIComponent(query)}` : "/notes");
            return;
          }
          if (!query) return;
          await run(async () => {
            const result = await api<{ hits: Hit[] }>(`/api/notes/sens?q=${encodeURIComponent(query)}`);
            setHits(result.hits);
          });
        })}
      >
        <label className="field" style={{ flex: "1 1 280px" }}>
          <span>Chercher dans les notes</span>
          <input className="input" name="q" type="search" defaultValue={q} maxLength={200} placeholder="un mot, ou une question" />
        </label>
        <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="sr">Mode de recherche</legend>
          <label className="toggle">
            <input type="radio" name="mode" checked={mode === "mots"} onChange={() => setMode("mots")} /> Par mots
          </label>
          <label className="toggle">
            <input type="radio" name="mode" checked={mode === "sens"} disabled={!semanticAvailable} onChange={() => setMode("sens")} /> Par
            le sens
          </label>
        </fieldset>
        <button type="submit" className="btn" disabled={busy}>
          Chercher
        </button>
      </form>
      {!semanticAvailable && (
        <p className="tiny muted">La recherche par le sens demande le service d&apos;empreintes du NAS (Réglages › Notes).</p>
      )}
      <Feedback error={error} />
      {hits && (
        <section aria-label="Résultats par le sens" className="stack" style={{ gap: 8 }}>
          {hits.length === 0 ? (
            <p className="muted">Aucune note assez proche de cette question.</p>
          ) : (
            <ul className="list" style={{ gap: 10 }}>
              {hits.map((h) => (
                <li key={h.id} className="stack" style={{ gap: 2 }}>
                  <span>
                    <Link href={`/notes/${h.id}`}>{h.title}</Link>
                    <span className="mono tiny muted"> · {Math.round(h.score * 100)} %</span>
                  </span>
                  <span className="tiny soft">{h.snippet}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

export function NoteActions({
  id,
  pinned,
  isTemplate,
  memoFailed,
}: {
  id: string;
  pinned: boolean;
  isTemplate: boolean;
  memoFailed: boolean;
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const patch = (body: Record<string, unknown>, message: string) => run(() => api(`/api/notes/${id}`, { method: "PATCH", body }), message);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void patch({ pinned: !pinned }, pinned ? "Note désépinglée." : "Note épinglée.")}
        >
          {pinned ? "Désépingler" : "Épingler"}
        </button>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void patch({ isTemplate: !isTemplate }, isTemplate ? "Ce n'est plus un modèle." : "Devenue un modèle.")}
        >
          {isTemplate ? "Ne plus servir de modèle" : "En faire un modèle"}
        </button>
        {memoFailed && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(`/api/notes/${id}/compte-rendu`, { body: {} }), "Compte rendu relancé.")}
          >
            Refaire le compte rendu
          </button>
        )}
        <button
          type="button"
          className="btn small danger"
          disabled={busy}
          onClick={() =>
            window.confirm("Retirer cette note ?") &&
            void run(async () => {
              await api(`/api/notes/${id}`, { method: "DELETE" });
              router.push("/notes");
            })
          }
        >
          Retirer la note
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** Bouton de l'agenda : ouvre la note de réunion de l'événement (la crée au premier clic). */
export function MeetingNoteButton({ eventId, existing }: { eventId: string; existing: string | null }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  if (existing) {
    return (
      <Link className="btn small" href={`/notes/${existing}`}>
        Note de réunion
      </Link>
    );
  }
  return (
    <span className="stack" style={{ gap: 4 }}>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const { id } = await api<{ id: string }>("/api/notes/reunion", { body: { eventId } });
            router.push(`/notes/${id}`);
          })
        }
      >
        Prendre des notes
      </button>
      <Feedback error={error} />
    </span>
  );
}

export function QuoteForm() {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/citations", {
              body: { text: text(data.get("text")), author: text(data.get("author")) || null, theme: text(data.get("theme")) || null },
            }),
          "Citation ajoutée.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Citation</span>
        <textarea className="input" name="text" required maxLength={2000} rows={2} />
      </label>
      <label className="field">
        <span>Auteur (facultatif)</span>
        <input className="input" name="author" maxLength={200} />
      </label>
      <label className="field">
        <span>Thème (facultatif)</span>
        <input className="input" name="theme" maxLength={60} placeholder="Stoïcisme" />
      </label>
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter la citation
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function QuoteRemove({ id, label }: { id: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => window.confirm("Retirer cette citation ?") && void run(() => api(`/api/citations/${id}`, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

/**
 * Les gestes d'une carte de la liste des notes : épingler et supprimer, sans
 * ouvrir la note (17 décembre, demande d'Alex). Supprimer demande confirmation
 * et retire la note de la liste aussitôt ; elle reste dans l'historique des éléments.
 */
export function NoteCardActions({ id, title, pinned }: { id: string; title: string; pinned: boolean }) {
  const { busy, error, run } = useAction();
  return (
    <div className="note-card-actions">
      <button
        type="button"
        className="icon-btn"
        disabled={busy}
        onClick={() => void run(() => api(`/api/notes/${id}`, { method: "PATCH", body: { pinned: !pinned } }))}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill={pinned ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M12 17v5M9 3h6l-1 7 4 3v2H6v-2l4-3z" strokeLinejoin="round" />
        </svg>
        <span className="sr">
          {pinned ? "Désépingler" : "Épingler"} « {title} »
        </span>
      </button>
      <button
        type="button"
        className="icon-btn danger"
        disabled={busy}
        onClick={() => window.confirm(`Supprimer la note « ${title} » ?`) && void run(() => api(`/api/notes/${id}`, { method: "DELETE" }))}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="sr">Supprimer « {title} »</span>
      </button>
      <Feedback error={error} />
    </div>
  );
}
