"use client";

import Link from "@/components/link";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { QuickAdd } from "../tasks/quick-add";
import { splitQuickNote } from "@/domains/notes/format";
import { AppointmentCapture } from "./appointment-capture";

type Option = { id: string; label: string };

type Mode = "task" | "note" | "appointment";
const MODE_LABELS: Record<Mode, string> = { task: "Tâche", note: "Note", appointment: "Rendez-vous" };

/**
 * La capture du cockpit (17 décembre) : une tâche comme avant, une note
 * rapide, ou (plan unique 09) un rendez-vous avec son aperçu modifiable, sans
 * quitter Aujourd'hui. La note prend sa première ligne pour titre ;
 * « #tigerstorm » la range dans le projet. Un mode n'est proposé que si son
 * module est actif.
 */
export function CaptureBar({
  today,
  contexts,
  categories,
  notes = true,
  agenda = false,
}: {
  today: string;
  contexts: Option[];
  categories: Option[];
  notes?: boolean;
  agenda?: boolean;
}) {
  const [mode, setMode] = useState<Mode>("task");
  const modes: Mode[] = ["task", ...(notes ? (["note"] as const) : []), ...(agenda ? (["appointment"] as const) : [])];
  return (
    <div className="capture-bar">
      {modes.length > 1 && (
        <div className="capture-modes" role="group" aria-label="Capturer">
          {modes.map((m) => (
            <button key={m} type="button" className="capture-mode" aria-pressed={mode === m} onClick={() => setMode(m)}>
              {MODE_LABELS[m]}
            </button>
          ))}
        </div>
      )}
      {mode === "appointment" ? (
        <AppointmentCapture today={today} contexts={contexts} />
      ) : mode === "task" ? (
        <QuickAdd
          today={today}
          contexts={contexts}
          categories={categories}
          destination="inbox"
          label="Capturer une tâche, une idée, un rendez-vous"
          help={false}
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
