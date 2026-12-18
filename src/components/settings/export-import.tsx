"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { upload } from "../use-api";

/**
 * Dépôt d'un fichier d'export RGPD (lot 20) : Netflix aujourd'hui, d'autres
 * services ensuite. Le compte rendu vient du serveur, en une phrase.
 */
export function ExportUpload({ endpoint, label, accept, button }: { endpoint: string; label: string; accept: string; button: string }) {
  const { busy, error, notice, run, setNotice } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const file = data.get("file");
        if (!(file instanceof File) || !file.size) return;
        const body = new FormData();
        body.set("file", file);
        let message = "";
        const ok = await run(async () => {
          message = (await upload<{ message: string }>(endpoint, body)).message;
        });
        if (ok) {
          form.reset();
          setNotice(message);
        }
      })}
    >
      <label className="field">
        <span>{label}</span>
        <input className="input" name="file" type="file" accept={accept} required />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Lecture du fichier…" : button}
        </button>
      </div>
    </form>
  );
}
