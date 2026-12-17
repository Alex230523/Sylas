"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api, upload } from "../use-api";

/**
 * Lien LinkedIn (lot 20) : sur la fiche d'une personne, et l'export
 * « Connections » de LinkedIn qui relie d'un coup les contacts existants.
 */
export function LinkedinField({ personId, url }: { personId: string; url: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="cluster"
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api(`/api/people/${personId}/linkedin`, { method: "PUT", body: { url: String(data.get("url") ?? "") || null } }),
          "Lien enregistré.",
        );
      })}
    >
      <label className="field" style={{ flex: 1 }}>
        <span>Profil LinkedIn</span>
        <input
          className="input"
          name="url"
          type="url"
          inputMode="url"
          maxLength={300}
          defaultValue={url ?? ""}
          placeholder="https://www.linkedin.com/in/…"
        />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Enregistrer
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

type Report = { connections: number; linked: number; alreadyLinked: number; notInContacts: number; ambiguous: number };

/** Le compte rendu de l'import, en une phrase. */
export function linkedinReportText(r: Report): string {
  return (
    [
      `${r.linked} contact${r.linked > 1 ? "s" : ""} relié${r.linked > 1 ? "s" : ""} à leur profil`,
      `${r.alreadyLinked} déjà relié${r.alreadyLinked > 1 ? "s" : ""}`,
      `${r.notInContacts} relation${r.notInContacts > 1 ? "s" : ""} hors de tes contacts (ignorée${r.notInContacts > 1 ? "s" : ""})`,
      ...(r.ambiguous
        ? [`${r.ambiguous} nom${r.ambiguous > 1 ? "s" : ""} porté${r.ambiguous > 1 ? "s" : ""} par plusieurs contacts : à relier à la main`]
        : []),
    ].join(", ") + "."
  );
}

export function LinkedinImport() {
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
        let report: Report | null = null;
        const ok = await run(async () => {
          report = await upload<Report>("/api/contacts/linkedin", body);
        });
        if (ok && report) {
          form.reset();
          setNotice(linkedinReportText(report));
        }
      })}
    >
      <label className="field">
        <span>Fichier Connections.csv</span>
        <input className="input" name="file" type="file" accept=".csv,text/csv" required />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Relier les profils
        </button>
      </div>
    </form>
  );
}
