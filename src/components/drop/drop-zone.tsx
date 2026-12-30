"use client";

import Link from "@/components/link";
import { useState, type DragEvent } from "react";
import type { FileSuggestion } from "@/domains/documents/suggest";
import { FileSuggestionNote, suggestionFor } from "../documents/document-forms";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api, upload } from "../use-api";

type Proposed = { id: string; summary: string };
type Reading =
  { status: "done"; title: string; summary: string; proposals: number } | { status: "unreadable" | "skipped"; reason: string } | null;

/**
 * La zone « Déposer » (17 décembre 2026) : un texte en vrac que Claude
 * découpe en propositions, ou un document rangé au coffre puis lu par
 * Claude. Rien n'est créé sans Alex : tout passe par « À valider ».
 */
export function DropText() {
  const { busy, error, notice, run } = useAction();
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ proposals: Proposed[]; skipped: number } | null>(null);
  return (
    <form
      className="stack"
      style={{ gap: 12 }}
      onSubmit={submitHandler(async () => {
        const ok = await run(async () => {
          setResult(await api<{ proposals: Proposed[]; skipped: number }>("/api/deposer", { body: { text } }));
        });
        if (ok) setText("");
      })}
    >
      <label className="field">
        <span>Texte en vrac</span>
        <textarea
          className="input textarea"
          rows={7}
          maxLength={8000}
          required
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"Rappeler le garagiste mardi\nPays visités : Japon (2019), Islande, Maroc\nUn jour : voir les aurores boréales"}
        />
      </label>
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy || text.trim().length < 3}>
          {busy ? "Claude trie…" : "Trier avec Claude"}
        </button>
        <span className="tiny muted">Rien n&apos;est créé sans toi : chaque élément devient une proposition.</span>
      </div>
      <Feedback error={error} notice={notice} />
      {result && (
        <div className="drop-result" role="status">
          {result.proposals.length === 0 ? (
            <p>Claude n&apos;a rien trouvé à ranger dans ce texte.</p>
          ) : (
            <>
              <p>
                <strong>
                  {result.proposals.length} proposition{result.proposals.length > 1 ? "s" : ""}
                </strong>{" "}
                à valider
                {result.skipped
                  ? ` (${result.skipped} élément${result.skipped > 1 ? "s" : ""} illisible${result.skipped > 1 ? "s" : ""} écarté${result.skipped > 1 ? "s" : ""})`
                  : ""}{" "}
                :
              </p>
              <ul className="list" style={{ gap: 4 }}>
                {result.proposals.map((p) => (
                  <li key={p.id}>{p.summary}</li>
                ))}
              </ul>
              <p>
                <Link href="/assistant#propositions">Valider dans « À valider »</Link>
              </p>
            </>
          )}
        </div>
      )}
    </form>
  );
}

const CATEGORY_OPTIONS = [
  ["contrat", "Contrat"],
  ["facture", "Facture"],
  ["garantie", "Garantie"],
  ["administratif", "Administratif"],
  ["autre", "Autre"],
  ["identite", "Papiers d'identité"],
  ["sante", "Santé (jamais lu par Claude)"],
] as const;

/** `readIdentity` : Alex a coché « Laisser Claude lire mes papiers d'identité » dans Réglages › Documents. */
export function DropDocument({ readIdentity = false }: { readIdentity?: boolean }) {
  const { busy, error, notice, run } = useAction();
  const [file, setFileOnly] = useState<File | null>(null);
  const [category, setCategory] = useState("contrat");
  const [suggestion, setSuggestion] = useState<FileSuggestion | null>(null);
  // Le nom du fichier dit souvent la catégorie : la proposer compte ici, car elle décide si Claude lit le document.
  const setFile = (next: File | null) => {
    setFileOnly(next);
    setSuggestion(suggestionFor(next));
  };
  const [read, setRead] = useState(true);
  const [over, setOver] = useState(false);
  const [result, setResult] = useState<{ id: string; reading: Reading } | null>(null);
  const neverRead = category === "sante" || (category === "identite" && !readIdentity);

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) setFile(dropped);
  };

  return (
    <form
      className="stack"
      style={{ gap: 12 }}
      onSubmit={submitHandler(async (data, formElement) => {
        if (!file) return;
        const form = new FormData();
        form.append("fichier", file);
        form.append("categorie", category);
        form.append("titre", String(data.get("titre") ?? ""));
        form.append("lire", read && !neverRead ? "1" : "0");
        const ok = await run(async () => {
          setResult(await upload<{ id: string; reading: Reading }>("/api/deposer/document", form));
        }, "Document rangé au coffre.");
        if (ok) {
          setFile(null);
          formElement.reset();
        }
      })}
    >
      <div
        className="drop-area"
        data-over={over || undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <p>{file ? `« ${file.name} » prêt à déposer` : "Glisse un PDF ici (contrat, facture, garantie…)"}</p>
        <label className="btn">
          Choisir un fichier
          <input
            className="sr"
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp,image/heic"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>
      <div className="cluster">
        <label className="field" style={{ flex: "1 1 240px" }}>
          <span>Titre (facultatif)</span>
          <input className="input" name="titre" maxLength={200} placeholder="Claude en proposera un" />
        </label>
        <label className="field">
          <span>Catégorie</span>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORY_OPTIONS.map(([id, label]) => (
              <option key={id} value={id}>
                {id === "identite" && !readIdentity ? `${label} (jamais lus par Claude)` : label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {suggestion && (
        <FileSuggestionNote
          suggestion={suggestion}
          fields={["category", "title"]}
          onApply={(form) => {
            if (suggestion.category) setCategory(suggestion.category);
            const title = form.elements.namedItem("titre");
            if (suggestion.title && title instanceof HTMLInputElement) title.value = suggestion.title;
            setSuggestion(null);
          }}
          onDismiss={() => setSuggestion(null)}
        />
      )}
      <label className="toggle">
        <input type="checkbox" checked={read && !neverRead} disabled={neverRead} onChange={(e) => setRead(e.target.checked)} />
        <span>
          Le faire lire par Claude (le texte du PDF, numéros sensibles masqués) : résumé, faits utiles, tâches proposées. SYLAS s&apos;en
          servira pour te répondre.
        </span>
      </label>
      <div>
        <button type="submit" className="btn primary" disabled={busy || !file}>
          {busy ? (read && !neverRead ? "Claude lit…" : "Dépôt…") : "Déposer"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
      {result && (
        <div className="drop-result" role="status">
          {result.reading?.status === "done" ? (
            <>
              <p>
                <strong>{result.reading.title}</strong>
              </p>
              <p className="soft">{result.reading.summary}</p>
              {result.reading.proposals > 0 && (
                <p>
                  {result.reading.proposals} tâche{result.reading.proposals > 1 ? "s" : ""} proposée
                  {result.reading.proposals > 1 ? "s" : ""} : <Link href="/assistant#propositions">les valider</Link>.
                </p>
              )}
            </>
          ) : result.reading ? (
            <p>Rangé, mais pas lu : {result.reading.reason}.</p>
          ) : (
            <p>Rangé au coffre.</p>
          )}
          <p>
            <Link href={`/documents/${result.id}`}>Ouvrir la fiche du document</Link>
          </p>
        </div>
      )}
    </form>
  );
}
