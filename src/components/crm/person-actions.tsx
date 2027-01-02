"use client";

import { ORGANIZATION_KINDS, ORGANIZATION_KIND_INFO } from "@/domains/crm/catalog";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MANUAL_INTERACTION_KINDS, INTERACTION_KINDS, RELATIONSHIP_KINDS, RELATIONSHIP_KIND_IDS } from "@/domains/crm/format";
import { fromDateTimeInput } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Actions de la fiche d'une personne : supprimer, noter un échange, relier
 * une autre personne, demander une proposition de message à Claude.
 */

export function DeletePersonButton({ id, name, icloud }: { id: string; name: string; icloud: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <div className="stack">
      <Feedback error={error} />
      <div>
        <button
          type="button"
          className="btn small danger"
          disabled={busy}
          onClick={async () => {
            const question = icloud
              ? `Supprimer « ${name} » ? La fiche sera aussi supprimée des contacts iCloud (iPhone, Mac).`
              : `Supprimer « ${name} » de SYLAS ?`;
            if (!window.confirm(question)) return;
            if (await run(() => api(`/api/people/${id}`, { method: "DELETE" }))) router.push("/contacts");
          }}
        >
          Supprimer la personne
        </button>
      </div>
    </div>
  );
}

export function InteractionForm({ personId }: { personId: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        // Champ vide = maintenant ; une heure saisie est une heure de Bruxelles.
        const raw = String(data.get("occurredAt") ?? "");
        const occurredAt = (fromDateTimeInput(raw) ?? new Date()).toISOString();
        const ok = await run(
          () =>
            api(`/api/people/${personId}/interactions`, {
              body: { kind: String(data.get("kind")), occurredAt, note: String(data.get("note") ?? "") },
            }),
          "Échange noté.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Type</span>
          <select className="select" name="kind" defaultValue="call">
            {MANUAL_INTERACTION_KINDS.map((k) => (
              <option key={k} value={k}>
                {INTERACTION_KINDS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Quand (vide = maintenant)</span>
          <input className="input" type="datetime-local" name="occurredAt" />
        </label>
      </div>
      <label className="field">
        <span>Ce qui s&apos;est dit</span>
        <textarea className="textarea" name="note" required maxLength={2000} rows={2} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          Noter l&apos;échange
        </button>
      </div>
    </form>
  );
}

export function DeleteInteractionButton({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => window.confirm("Retirer cet échange noté ?") && run(() => api(`/api/interactions/${id}`, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> cet échange</span>
      </button>
      {error && (
        <span role="alert" className="tiny danger">
          {error}
        </span>
      )}
    </>
  );
}

type Result = { id: string; title: string };

export function RelationshipForm({ personId }: { personId: string }) {
  const { busy, error, notice, run } = useAction();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [chosen, setChosen] = useState<Result | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || chosen) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}&kind=person`, { signal: controller.signal, cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data: { results: Result[] }) => setResults(data.results.filter((r) => r.id !== personId).slice(0, 8)))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, personId, chosen]);

  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        if (!chosen) return;
        const ok = await run(
          () =>
            api(`/api/people/${personId}/relationships`, {
              body: { otherId: chosen.id, kind: String(data.get("kind")), label: String(data.get("label") ?? "") || null },
            }),
          "Relation ajoutée.",
        );
        if (ok) {
          form.reset();
          setChosen(null);
          setQuery("");
        }
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Personne</span>
          <input
            className="input"
            value={chosen ? chosen.title : query}
            onChange={(e) => {
              setChosen(null);
              setQuery(e.target.value);
            }}
            placeholder="Rechercher un nom"
            autoComplete="off"
            required
          />
        </label>
        <label className="field">
          <span>Relation</span>
          <select className="select" name="kind" defaultValue="famille">
            {RELATIONSHIP_KIND_IDS.map((k) => (
              <option key={k} value={k}>
                {RELATIONSHIP_KINDS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Précision (facultatif)</span>
          <input className="input" name="label" maxLength={60} placeholder="sœur, coach…" />
        </label>
      </div>
      {!chosen && results.length > 0 && query.trim().length >= 2 && (
        <ul className="list" aria-label="Personnes trouvées">
          {results.map((r) => (
            <li key={r.id} className="row">
              <span>{r.title}</span>
              <button type="button" className="btn small" onClick={() => setChosen(r)}>
                Choisir<span className="sr"> {r.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy || !chosen}>
          Relier
        </button>
      </div>
    </form>
  );
}

export function RemoveRelationshipButton({ id, name }: { id: string; name: string }) {
  const { busy, run } = useAction();
  return (
    <button
      type="button"
      className="btn small danger"
      disabled={busy}
      onClick={() =>
        window.confirm(`Retirer la relation avec « ${name} » ?`) && run(() => api(`/api/relationships/${id}`, { method: "DELETE" }))
      }
    >
      Retirer<span className="sr"> la relation avec {name}</span>
    </button>
  );
}

export function MessageSuggestion({ personId, defaultOccasion }: { personId: string; defaultOccasion: "birthday" | "keep_in_touch" }) {
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        setCopied(false);
        await run(async () => {
          const result = await api<{ text: string }>(`/api/people/${personId}/message`, {
            body: { occasion: String(data.get("occasion")), instruction: String(data.get("instruction") ?? "") || null },
          });
          setText(result.text);
        });
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Occasion</span>
          <select className="select" name="occasion" defaultValue={defaultOccasion}>
            <option value="birthday">Anniversaire</option>
            <option value="keep_in_touch">Reprendre contact</option>
          </select>
        </label>
        <label className="field">
          <span>Consigne (facultatif)</span>
          <input className="input" name="instruction" maxLength={300} placeholder="plus court, en néerlandais…" />
        </label>
      </div>
      <p className="tiny muted">Claude reçoit le prénom, la relation et l&apos;occasion ; rien n&apos;est envoyé : tu copies le texte.</p>
      <Feedback error={error} />
      <div className="cluster">
        <button type="submit" className="btn small" disabled={busy}>
          {busy ? "Claude écrit…" : text ? "Autre proposition" : "Proposer un message"}
        </button>
      </div>
      {text && (
        <div className="stack">
          <label className="field">
            <span>Message proposé</span>
            <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1000} />
          </label>
          <div className="cluster">
            <button
              type="button"
              className="btn small primary"
              onClick={async () => {
                await navigator.clipboard.writeText(text);
                setCopied(true);
              }}
            >
              Copier
            </button>
            {copied && (
              <span role="status" className="tiny">
                Copié.
              </span>
            )}
          </div>
        </div>
      )}
    </form>
  );
}

export function OrganizationForm({
  organization,
  contexts,
}: {
  organization: { id: string; website: string | null; emailDomain: string | null; notes: string | null; contextId: string | null };
  contexts: { id: string; label: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const text = (key: string) => String(data.get(key) ?? "").trim() || null;
        await run(
          () =>
            api(`/api/organizations/${organization.id}`, {
              method: "PATCH",
              body: { website: text("website"), emailDomain: text("emailDomain"), notes: text("notes"), contextId: text("contextId") },
            }),
          "Organisation enregistrée.",
        );
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Site</span>
          <input
            className="input"
            name="website"
            type="url"
            defaultValue={organization.website ?? ""}
            maxLength={500}
            placeholder="https://"
          />
        </label>
        <label className="field">
          <span>Domaine des adresses mail</span>
          <input
            className="input"
            name="emailDomain"
            defaultValue={organization.emailDomain ?? ""}
            maxLength={200}
            placeholder="exemple.be"
          />
        </label>
        <label className="field">
          <span>Contexte</span>
          <select className="select" name="contextId" defaultValue={organization.contextId ?? ""}>
            <option value="">Aucun</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Notes</span>
        <textarea className="textarea" name="notes" defaultValue={organization.notes ?? ""} maxLength={5000} rows={3} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

export function NewOrganizationForm() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      style={{ alignItems: "flex-end" }}
      onSubmit={submitHandler(async (data) => {
        let id: string | null = null;
        const ok = await run(async () => {
          id = (
            await api<{ organization: { id: string } }>("/api/organizations", {
              body: { name: String(data.get("name") ?? ""), kind: String(data.get("kind") ?? "") || null },
            })
          ).organization.id;
        });
        if (ok && id) router.push(`/contacts/organisations/${id}`);
      })}
    >
      <label className="field" style={{ flex: "1 1 240px" }}>
        <span>Nouvelle organisation</span>
        <input className="input" name="name" required maxLength={200} />
      </label>
      <label className="field">
        <span>Type (facultatif)</span>
        <select className="select" name="kind" defaultValue="">
          <option value="">Sans type</option>
          {ORGANIZATION_KINDS.map((k) => (
            <option key={k} value={k}>
              {ORGANIZATION_KIND_INFO[k].label}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn" disabled={busy}>
        Créer
      </button>
      <Feedback error={error} />
    </form>
  );
}
