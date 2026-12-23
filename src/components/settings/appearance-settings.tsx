"use client";

import { useEffect, useRef, useState } from "react";
import { api, upload } from "../use-api";
import { Feedback, useAction } from "../use-action";

/**
 * Réglages › Apparence (Communication V7, M4) : thème, fond, transparence. Chaque choix s'essaie tout de
 * suite sur les vraies surfaces de SYLAS (le menu, le cadre, les panneaux autour de ce formulaire) ; rien
 * n'est enregistré avant « Appliquer », et « Annuler » ou quitter la page rend l'apparence enregistrée.
 */
type Theme = "system" | "light" | "dark";
type Wallpaper = "aurore" | "brume" | "uni" | "custom";
type Draft = { theme: Theme; wallpaper: Wallpaper; transparency: number };

const THEMES: { id: Theme; label: string }[] = [
  { id: "system", label: "Système" },
  { id: "light", label: "Clair" },
  { id: "dark", label: "Sombre" },
];
const WALLPAPERS: { id: Wallpaper; label: string }[] = [
  { id: "aurore", label: "Aurore" },
  { id: "brume", label: "Brume" },
  { id: "uni", label: "Uni" },
  { id: "custom", label: "Mon image" },
];

/** La même borne et les mêmes taux que le serveur (src/domains/appearance) : la prévisualisation dit vrai. */
const MAX_TRANSPARENCY = 60;
function opacities(t: number) {
  return { frame: 100 - Math.round(t / 2), panel: 100 - t, list: Math.round(100 - t * 0.7), reader: 100 - Math.min(t, 2) };
}

function paint(draft: Draft, digest: string | null) {
  const root = document.documentElement;
  root.dataset.theme = draft.theme;
  root.dataset.wallpaper = draft.wallpaper;
  root.dataset.glass = draft.transparency === 0 ? "opaque" : "frosted";
  const o = opacities(draft.transparency);
  root.style.setProperty("--glass-frame", `${o.frame}%`);
  root.style.setProperty("--glass-panel", `${o.panel}%`);
  root.style.setProperty("--glass-list", `${o.list}%`);
  root.style.setProperty("--glass-reader", `${o.reader}%`);
  if (digest) root.style.setProperty("--wallpaper-image", `url("/api/reglages/apparence/fond?v=${digest}")`);
  else root.style.removeProperty("--wallpaper-image");
}

export function AppearanceSettings({ saved, digest: savedDigest, maxBytes }: { saved: Draft; digest: string | null; maxBytes: number }) {
  const { busy, error, notice, run } = useAction();
  const [draft, setDraft] = useState<Draft>(saved);
  const [digest, setDigest] = useState(savedDigest);
  const applied = useRef({ draft: saved, digest: savedDigest });
  useEffect(() => {
    applied.current = { draft: saved, digest: savedDigest };
  }, [saved, savedDigest]);
  const dirty = draft.theme !== saved.theme || draft.wallpaper !== saved.wallpaper || draft.transparency !== saved.transparency;

  // L'essai se voit sur toute la page ; en partant sans appliquer, l'apparence enregistrée revient.
  useEffect(() => paint(draft, digest), [draft, digest]);
  useEffect(() => () => paint(applied.current.draft, applied.current.digest), []);
  // Après « Appliquer » ou « Réinitialiser », le serveur renvoie l'apparence enregistrée : le brouillon la suit.
  // Comparé par valeur : un simple rafraîchissement (après l'import d'une image) ne doit pas effacer l'essai en cours.
  const savedKey = `${saved.theme}/${saved.wallpaper}/${saved.transparency}`;
  const [lastKey, setLastKey] = useState(savedKey);
  if (lastKey !== savedKey) {
    setLastKey(savedKey);
    setDraft(saved);
  }
  const [lastDigest, setLastDigest] = useState(savedDigest);
  if (lastDigest !== savedDigest) {
    setLastDigest(savedDigest);
    setDigest(savedDigest);
  }

  const set = (values: Partial<Draft>) => setDraft((old) => ({ ...old, ...values }));
  const o = opacities(draft.transparency);

  return (
    <div className="stack">
      <fieldset className="field-group">
        <legend className="lbl">Thème</legend>
        <div className="segmented">
          {THEMES.map((theme) => (
            <label key={theme.id}>
              <input
                className="sr"
                type="radio"
                name="theme"
                value={theme.id}
                checked={draft.theme === theme.id}
                onChange={() => set({ theme: theme.id })}
              />
              {theme.label}
            </label>
          ))}
        </div>
        <p className="tiny muted">« Système » suit le réglage clair ou sombre de l&apos;appareil, sans recharger la page.</p>
      </fieldset>

      <fieldset className="field-group">
        <legend className="lbl">Fond</legend>
        <div className="wallpaper-grid">
          {WALLPAPERS.map((w) => {
            const unavailable = w.id === "custom" && !digest;
            return (
              <label
                key={w.id}
                className="wallpaper-choice"
                data-wallpaper={w.id}
                data-disabled={unavailable || undefined}
                style={w.id === "custom" && digest ? { backgroundImage: `url("/api/reglages/apparence/fond?v=${digest}")` } : undefined}
              >
                <input
                  className="sr"
                  type="radio"
                  name="wallpaper"
                  value={w.id}
                  checked={draft.wallpaper === w.id}
                  disabled={unavailable}
                  onChange={() => set({ wallpaper: w.id })}
                />
                <span>{w.id === "custom" && !digest ? "Mon image (à importer)" : w.label}</span>
              </label>
            );
          })}
        </div>
        <div className="cluster" style={{ alignItems: "flex-end" }}>
          <label className="field">
            <span>Importer une image (JPEG, PNG ou WebP, {Math.round(maxBytes / 1024 / 1024)} Mo au plus)</span>
            <input
              className="input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                if (file.size > maxBytes) {
                  void run(() => Promise.reject(new Error("Image trop lourde : 4 Mo au plus.")));
                  return;
                }
                const form = new FormData();
                form.append("fichier", file);
                void run(async () => {
                  const result = await upload<{ digest: string }>("/api/reglages/apparence/fond", form);
                  setDigest(result.digest);
                  set({ wallpaper: "custom" });
                }, "Image importée : elle reste sur SYLAS, recadrée au centre. Appuie sur « Appliquer » pour la garder.");
              }}
            />
          </label>
          {digest && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api("/api/reglages/apparence/fond", { method: "DELETE" });
                  setDigest(null);
                  if (draft.wallpaper === "custom") set({ wallpaper: "aurore" });
                }, "Image supprimée de SYLAS.")
              }
            >
              Supprimer mon image
            </button>
          )}
        </div>
      </fieldset>

      <fieldset className="field-group">
        <legend className="lbl">Transparence</legend>
        <label className="field">
          <span>
            Transparence des panneaux : <b className="mono">{draft.transparency} %</b>
          </span>
          <input
            type="range"
            min={0}
            max={MAX_TRANSPARENCY}
            step={1}
            value={draft.transparency}
            onChange={(event) => set({ transparency: Number(event.target.value) })}
            aria-valuetext={`${draft.transparency} %`}
          />
        </label>
        <p className="tiny muted">
          Dossiers {100 - o.panel} %, liste {100 - o.list} %, lecture {100 - o.reader} % ; le contenu d&apos;un mail reste opaque. À 0 %,
          les surfaces sont pleines et sans flou ; elles le sont aussi quand l&apos;appareil demande moins de transparence.
        </p>
      </fieldset>

      <section className="appearance-preview" aria-label="Aperçu des surfaces">
        <div className="pane" data-surface="folders">
          <p className="lbl">Dossiers</p>
          <p className="tiny soft">Boîte de réception</p>
        </div>
        <div className="pane" data-surface="list">
          <p className="lbl">Liste</p>
          <p className="tiny soft">Un mail fictif, exemple.test</p>
        </div>
        <div className="pane" data-surface="reader">
          <p className="lbl">Lecture</p>
          <div className="paper tiny">Le papier d&apos;un mail reste blanc et opaque.</div>
        </div>
      </section>

      <div className="cluster">
        <button
          type="button"
          className="btn primary"
          disabled={busy || !dirty}
          onClick={() => void run(() => api("/api/reglages/apparence", { body: draft }), "Apparence enregistrée.")}
        >
          Appliquer
        </button>
        <button type="button" className="btn" disabled={busy || !dirty} onClick={() => setDraft(saved)}>
          Annuler
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void run(() => api("/api/reglages/apparence", { body: { reset: true } }), "Apparence d'origine rétablie.")}
        >
          Réinitialiser
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
