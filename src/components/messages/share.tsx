"use client";
import { useState, useRef } from "react";
import { platforms, previewFile, type Preview, type Platform } from "@/domains/messages/share-format";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";
function localTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}
export function ShareMessage({ source }: { source?: string }) {
  const [platform, setPlatform] = useState<Platform>(platforms.find((p) => p === source) ?? "WhatsApp");
  const [preview, setPreview] = useState<Preview[]>([]);
  const [sender, setSender] = useState("");
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [info, setInfo] = useState("");
  const version = useRef(0);
  const { run, busy, error } = useAction();
  function clear() {
    version.current++;
    setPreview([]);
    setSender("");
    setText("");
    setDate("");
    setInfo("");
  }
  function choose(p: Preview) {
    setSender(p.sender);
    setText(p.text);
    setDate(localTime(new Date(p.received)));
    setInfo("Vérifie le nom, l’heure et le texte avant de les enregistrer.");
  }
  return (
    <details open={!!source} className="stack">
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>＋ Ajouter un message depuis le Mac ou l’iPhone</summary>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const timestamp = new Date(date);
          if (!Number.isFinite(timestamp.getTime()) || timestamp.getTime() > Date.now() + 60000) {
            setInfo("Vérifie la date et l’heure de réception.");
            return;
          }
          setInfo("");
          await run(async () => {
            const result = await api<{ created: boolean }>("/api/messages/partage", {
              body: { platform, sender, text, received: timestamp.toISOString() },
            });
            clear();
            setInfo(result.created ? "Extrait enregistré." : "Cet extrait est déjà dans Messages.");
          });
        }}
      >
        <fieldset
          disabled={busy}
          style={{ minWidth: 0, padding: 12, border: "1px solid var(--border)", borderRadius: 12 }}
          className="stack"
        >
          <p className="soft">
            Partage manuel. Seul l’extrait confirmé est enregistré, sans analyse IA. Aucune action dans la messagerie d’origine.
          </p>
          <label className="field">
            Source
            <select
              className="select"
              value={platform}
              onChange={(e) => {
                clear();
                setPlatform(e.target.value as Platform);
              }}
            >
              {platforms.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Aperçu local facultatif ·{" "}
            {platform === "WhatsApp"
              ? "conversation .txt, dates jour/mois/année"
              : platform === "LinkedIn"
                ? "messages.csv, colonnes FROM, DATE, CONTENT"
                : "conversation message_1.json"}{" "}
            · 2 Mo maximum
            <input
              key={platform}
              type="file"
              accept={platform === "WhatsApp" ? ".txt" : platform === "LinkedIn" ? ".csv" : ".json"}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                clear();
                const ticket = version.current;
                if (file.size > 2000000) {
                  setInfo("Fichier trop volumineux. Colle un extrait.");
                  return;
                }
                try {
                  const raw = await file.text();
                  if (ticket !== version.current) return;
                  const rows = previewFile(platform, raw);
                  setPreview(rows);
                  setInfo(
                    rows.length
                      ? "Choisis un message reçu parmi les 200 derniers textes reconnus."
                      : "Aucun texte reconnu. Colle un extrait.",
                  );
                } catch {
                  setInfo("Format non reconnu. Décompresse l’archive ou colle un extrait.");
                }
              }}
            />
          </label>
          {preview.length > 0 && (
            <select
              className="select"
              aria-label="Choisir un extrait"
              value=""
              onChange={(e) => {
                const p = preview[Number(e.target.value)];
                if (p) choose(p);
              }}
            >
              <option value="" disabled>
                Choisir parmi {preview.length} extraits…
              </option>
              {preview.map((p, i) => (
                <option key={i} value={i}>
                  {new Date(p.received).toLocaleString("fr-BE")} · {p.sender} · {p.text.slice(0, 60)}
                </option>
              ))}
            </select>
          )}
          <label className="field">
            Expéditeur
            <input className="input" required maxLength={120} value={sender} onChange={(e) => setSender(e.target.value)} />
          </label>
          <label className="field">
            Reçu le · heure locale
            <input type="datetime-local" step="1" className="input" required value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            Extrait · {text.length}/4 000
            <textarea
              className="textarea"
              required
              rows={4}
              maxLength={4000}
              placeholder="Colle le message ici…"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (!date) setDate(localTime(new Date()));
              }}
            />
          </label>
          <div className="cluster">
            <button
              type="submit"
              className="btn primary"
              disabled={!sender.trim() || !text.trim() || text.length > 4000 || sender.length > 120}
            >
              Enregistrer cet extrait
            </button>
            <button type="button" className="btn" onClick={clear}>
              Effacer
            </button>
          </div>
        </fieldset>
        <Feedback error={error} notice={info} />
      </form>
    </details>
  );
}
export function RemoveShared({ id }: { id: string }) {
  const { run, busy, error } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() => {
          if (window.confirm("Supprimer cet extrait de SYLAS ? Le message d’origine restera intact."))
            void run(() => api("/api/messages/partage", { method: "DELETE", body: { id } }));
        }}
      >
        Supprimer l’extrait
      </button>
      <Feedback error={error} />
    </>
  );
}
