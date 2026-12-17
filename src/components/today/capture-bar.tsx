"use client";

import Link from "next/link";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { QuickAdd } from "../tasks/quick-add";
import { splitQuickNote } from "@/domains/notes/format";

type Option = { id: string; label: string };

/**
 * La capture du cockpit (17 décembre) : une tâche comme avant, ou une note
 * rapide, sans quitter Aujourd'hui. La note prend sa première ligne pour titre ;
 * « #tigerstorm » la range dans le projet.
 */
export function CaptureBar({ today, contexts, categories }: { today: string; contexts: Option[]; categories: Option[] }) {
  const [mode, setMode] = useState<"task" | "note">("task");
  return (
    <div className="capture-bar">
      <div className="capture-modes" role="group" aria-label="Capturer">
        <button type="button" className="capture-mode" aria-pressed={mode === "task"} onClick={() => setMode("task")}>
          Tâche
        </button>
        <button type="button" className="capture-mode" aria-pressed={mode === "note"} onClick={() => setMode("note")}>
          Note
        </button>
      </div>
      {mode === "task" ? (
        <QuickAdd
          today={today}
          contexts={contexts}
          categories={categories}
          destination="inbox"
          label="Capturer une tâche, une idée, un rendez-vous"
        />
      ) : (
        <QuickNote contexts={contexts} />
      )}
    </div>
  );
}

function QuickNote({ contexts }: { contexts: Option[] }) {
  const { busy, error, notice, run } = useAction();
  const [text, setText] = useState("");
  const [created, setCreated] = useState<{ id: string; title: string } | null>(null);
  return (
    <form
      className="capture-note"
      onSubmit={submitHandler(async () => {
        const note = splitQuickNote(text, contexts);
        const body = {
          type: "doc",
          content: note.text
            ? note.text
                .split("\n")
                .map((line) => (line.trim() ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" }))
            : [{ type: "paragraph" }],
        };
        const ok = await run(async () => {
          const { id } = await api<{ id: string }>("/api/notes", { body: { title: note.title, body, contextId: note.contextId } });
          setCreated({ id, title: note.title });
        }, "Note enregistrée.");
        if (ok) setText("");
      })}
    >
      <label className="field">
        <span>Note rapide</span>
        <textarea
          className="input textarea"
          rows={2}
          maxLength={5000}
          value={text}
          placeholder="Première ligne = titre. #tigerstorm pour la ranger dans le projet."
          onChange={(e) => setText(e.target.value)}
          required
        />
      </label>
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy || !text.trim()}>
          Noter
        </button>
        {created && (
          <Link className="tiny" href={`/notes/${created.id}`}>
            Ouvrir « {created.title} »
          </Link>
        )}
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
