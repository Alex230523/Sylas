"use client";

import { useState } from "react";
import { PLATFORMS, type IdentityPlatform } from "@/domains/crm/catalog";
import { PLATFORM_INFO, profileUrl } from "@/domains/crm/profiles";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./person-details.module.css";

type Profile = { id: string; platform: IdentityPlatform; value: string; label: string | null; isPrimary: boolean };
const PATH = "/api/contacts/profils";

/** Une identité : un lien quand la plateforme a une page publique, sinon sa valeur telle quelle. */
export function ProfileValue({ profile }: { profile: Pick<Profile, "platform" | "value" | "label"> }) {
  const url = profileUrl(profile.platform, profile.value);
  const text = profile.label ?? (/^https?:/i.test(profile.value) ? `Profil ${PLATFORM_INFO[profile.platform].label}` : profile.value);
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {text}
      <span className="sr"> ({PLATFORM_INFO[profile.platform].label}, nouvel onglet)</span>
    </a>
  ) : (
    <span>{text}</span>
  );
}

export function PersonProfiles({ personId, profiles }: { personId: string; profiles: Profile[] }) {
  const [platform, setPlatform] = useState<IdentityPlatform>("instagram");
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {profiles.length === 0 ? (
        <p className="empty">Aucun profil noté.</p>
      ) : (
        <ul className={styles.rows}>
          {profiles.map((p) => (
            <li key={p.id} className={styles.row}>
              <span className={styles.text}>
                <span className={styles.label}>
                  {PLATFORM_INFO[p.platform].label}
                  {p.isPrimary && " · principal"}
                </span>
                <ProfileValue profile={p} />
              </span>
              <button
                type="button"
                className="btn small danger"
                disabled={busy}
                onClick={() =>
                  window.confirm(`Retirer ce profil ${PLATFORM_INFO[p.platform].label} de la fiche ?`) &&
                  run(() => api(`${PATH}/${p.id}`, { method: "DELETE" }), "Profil retiré.")
                }
              >
                Retirer<span className="sr"> {`${PLATFORM_INFO[p.platform].label} : ${p.value}`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className={`tiny ${styles.summary}`}>Ajouter un profil</summary>
        <form
          className="stack"
          aria-label="Ajouter un profil"
          onSubmit={submitHandler(async (data, form) => {
            const ok = await run(
              () =>
                api(PATH, {
                  body: {
                    personId,
                    platform,
                    value: String(data.get("value")),
                    label: String(data.get("label") ?? "") || null,
                    isPrimary: data.get("isPrimary") === "on",
                  },
                }),
              "Profil ajouté.",
            );
            if (ok) form.reset();
          })}
        >
          <div className="form-grid">
            <label className="field">
              <span>Plateforme</span>
              <select className="select" value={platform} onChange={(e) => setPlatform(e.target.value as IdentityPlatform)}>
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {PLATFORM_INFO[p].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Profil ({PLATFORM_INFO[platform].hint})</span>
              <input className="input" name="value" required maxLength={500} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            </label>
            <label className="field">
              <span>Nom affiché (facultatif)</span>
              <input className="input" name="label" maxLength={60} autoComplete="off" />
            </label>
          </div>
          <label className="toggle">
            <input type="checkbox" name="isPrimary" /> Profil principal sur cette plateforme
          </label>
          <div>
            <button type="submit" className="btn small" disabled={busy}>
              Ajouter
            </button>
          </div>
        </form>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
