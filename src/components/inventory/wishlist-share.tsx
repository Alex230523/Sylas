"use client";

import { useState } from "react";
import { formatDay } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Partager par un lien » (30/12/2026) : Alex crée un lien, le copie (il n'est montré qu'une fois), le retire quand
 * il veut. Rien ici ne dit ce que les visiteurs ont coché : « Tout remettre à zéro » efface sans montrer.
 */
export type ShareLinkView = { id: string; label: string; createdOn: string };

export function WishlistShare({ links }: { links: ShareLinkView[] }) {
  const { busy, error, notice, run } = useAction();
  const [fresh, setFresh] = useState<{ label: string; tailnet: string; internet: string } | null>(null);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        onSubmit={submitHandler(async (data, form) => {
          const label = String(data.get("label") ?? "").trim();
          const ok = await run(async () => {
            const { token } = await api<{ token: string }>("/api/inventaire/envies/liens", { body: { label } });
            const here = new URL(window.location.href);
            const internet = new URL(here.origin);
            internet.port = "8443";
            setFresh({ label, tailnet: `${here.origin}/api/w/${token}`, internet: `${internet.origin}/api/w/${token}` });
          });
          if (ok) form.reset();
        })}
      >
        <label className="field" style={{ flex: "1 1 220px" }}>
          <span>Pour qui est ce lien</span>
          <input className="input" name="label" required maxLength={80} placeholder="Famille, anniversaire…" />
        </label>
        <button type="submit" className="btn primary" disabled={busy}>
          Créer un lien
        </button>
      </form>
      {fresh && (
        <div className="stack" role="status" style={{ gap: 6 }}>
          <p>
            <strong>Lien « {fresh.label} » créé.</strong> Copie-le maintenant : SYLAS ne le montrera plus.
          </p>
          <label className="field">
            <span>Adresse sur Internet (une fois la page ouverte, voir ci-dessous)</span>
            <input className="input mono" readOnly value={fresh.internet} onFocus={(e) => e.target.select()} />
          </label>
          <label className="field">
            <span>Adresse sur ton réseau Tailscale</span>
            <input className="input mono" readOnly value={fresh.tailnet} onFocus={(e) => e.target.select()} />
          </label>
        </div>
      )}
      {links.length > 0 && (
        <ul className="list" style={{ gap: 6 }} aria-label="Liens actifs">
          {links.map((l) => (
            <li key={l.id} className="row">
              <span>
                {l.label} <span className="tiny muted">· créé le {formatDay(l.createdOn)}</span>
              </span>
              <button
                type="button"
                className="btn small danger"
                disabled={busy}
                onClick={() =>
                  window.confirm(`Retirer le lien « ${l.label} » ? Il ne s'ouvrira plus. Ce qui a été pris reste pris.`) &&
                  void run(() => api(`/api/inventaire/envies/liens/${l.id}`, { method: "DELETE" }), "Lien retiré.")
                }
              >
                Retirer<span className="sr"> le lien {l.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            window.confirm("Effacer tout ce que les visiteurs des liens ont coché ? Tu ne verras pas ce qui était coché.") &&
            void run(() => api("/api/inventaire/envies/liens/zero", { body: {} }), "Remis à zéro.")
          }
        >
          Tout remettre à zéro
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
