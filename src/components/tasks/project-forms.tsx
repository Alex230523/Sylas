"use client";

import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import type { Option } from "./task-editor";

/** « 8 000,50 » ou « 8000.5 » → 8000.5 ; vide → null (un projet qui n'est pas un dossier). */
const amountOf = (raw: string): number | null => {
  const clean = raw.replace(/\s/g, "").replace(",", ".");
  return clean ? Number(clean) : null;
};

/** Création d'un projet (ou d'un sous-projet). */
export function ProjectCreateForm({ contexts, parents }: { contexts: Option[]; parents: Option[] }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() =>
          api("/api/projects", {
            body: {
              title: String(data.get("title") ?? ""),
              contextId: String(data.get("contextId") ?? "") || null,
              parentProjectId: String(data.get("parentProjectId") ?? "") || null,
            },
          }),
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Nouveau projet</span>
          <input className="input" name="title" required maxLength={200} placeholder="Subside 2027" />
        </label>
        <label className="field">
          <span>Contexte</span>
          <select className="select" name="contextId" defaultValue="">
            <option value="">Aucun</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Sous-projet de</span>
          <select className="select" name="parentProjectId" defaultValue="">
            <option value="">—</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Feedback error={error} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Créer le projet
        </button>
      </div>
    </form>
  );
}

/** Ajout d'une tâche dans un projet (sous une rubrique éventuelle). */
export function ProjectTaskForm({ projectId }: { projectId: string }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const heading = String(data.get("heading") ?? "").trim();
        const ok = await run(() =>
          api("/api/tasks", { body: { title: String(data.get("title") ?? ""), projectId, heading: heading || null, status: "todo" } }),
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Nouvelle tâche du projet</span>
          <input className="input" name="title" required maxLength={500} />
        </label>
        <label className="field">
          <span>Rubrique (facultatif)</span>
          <input className="input" name="heading" maxLength={100} />
        </label>
      </div>
      <Feedback error={error} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter
        </button>
      </div>
    </form>
  );
}

/** Renommer, changer le contexte ou l'état, noter le dossier (date de dépôt, montant demandé), archiver un projet. */
export function ProjectEditor({
  project,
  contexts,
}: {
  project: {
    id: string;
    title: string;
    notes: string | null;
    contextId: string | null;
    status: string;
    filingOn: string | null;
    requestedEur: number | null;
  };
  contexts: Option[];
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api(`/api/projects/${project.id}`, {
              method: "PATCH",
              body: {
                title: String(data.get("title") ?? ""),
                notes: String(data.get("notes") ?? "").trim() || null,
                contextId: String(data.get("contextId") ?? "") || null,
                status: String(data.get("status")),
                filingOn: String(data.get("filingOn") ?? "") || null,
                requestedEur: amountOf(String(data.get("requestedEur") ?? "")),
              },
            }),
          "Projet enregistré.",
        ),
      )}
    >
      <div className="form-grid">
        <label className="field">
          <span>Nom</span>
          <input className="input" name="title" defaultValue={project.title} required maxLength={200} />
        </label>
        <label className="field">
          <span>Contexte</span>
          <select className="select" name="contextId" defaultValue={project.contextId ?? ""}>
            <option value="">Aucun</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>État</span>
          <select className="select" name="status" defaultValue={project.status}>
            <option value="active">Actif</option>
            <option value="paused">En pause</option>
            <option value="done">Terminé</option>
          </select>
        </label>
        <label className="field">
          <span>Date de dépôt du dossier</span>
          <input className="input" name="filingOn" type="date" defaultValue={project.filingOn ?? ""} />
        </label>
        <label className="field">
          <span>Montant demandé (€)</span>
          <input
            className="input"
            name="requestedEur"
            inputMode="decimal"
            defaultValue={project.requestedEur === null ? "" : String(project.requestedEur).replace(".", ",")}
            pattern="[0-9 ]*([,.][0-9]{1,2})?"
            placeholder="Facultatif"
          />
        </label>
      </div>
      <label className="field">
        <span>Notes</span>
        <textarea className="input textarea" name="notes" defaultValue={project.notes ?? ""} maxLength={5000} rows={3} />
      </label>
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
        <button
          type="button"
          className="btn danger"
          disabled={busy}
          onClick={async () => {
            if (await run(() => api(`/api/projects/${project.id}`, { method: "DELETE" }))) router.push("/taches/projets");
          }}
        >
          Archiver le projet
        </button>
      </div>
    </form>
  );
}
