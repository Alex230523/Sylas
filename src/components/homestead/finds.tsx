"use client";

import { useEffect, useRef } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { RemoveButton, type Option } from "./forms";

/**
 * Trouvailles du Homestead (lot 11, ADR 0038) : le champ unique, la boîte
 * « À trier » (proposition de Claude à valider) et la fiche d'une trouvaille.
 * Les libellés viennent du serveur (src/domains/homestead/finds-format.ts).
 */
export type FindChoices = { kinds: Option[]; statuses: Option[]; themes: Option[]; spaces: Option[]; elements: Option[] };

export type FindView = {
  id: string;
  title: string;
  notes: string | null;
  kind: string | null;
  status: string;
  theme: string | null;
  shelf: string | null;
  elementId: string | null;
  spaceId: string | null;
  url: string | null;
  site: string | null;
  price: number | null;
  pros: string | null;
  cons: string | null;
  rawText: string | null;
  hasImage: boolean;
  proposal: { kind: string; theme: string; title: string; spaceId: string | null; elementId: string | null; summary: string | null } | null;
  proposalStatus: string;
};

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const amount = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};

function Select({
  label,
  name,
  options,
  value,
  empty,
}: {
  label: string;
  name: string;
  options: Option[];
  value?: string | null;
  empty?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className="select" name={name} defaultValue={value ?? ""}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Le champ unique : un lien, une phrase, ou les deux ; Entrée et c'est rangé dans « À trier ». */
export function QuickAddFind({ focusOnHash = false }: { focusOnHash?: boolean }) {
  const { busy, error, notice, run, setNotice } = useAction();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // La palette (⌘K) ouvre cette page sur #ajouter : le curseur est déjà dans le champ.
    if (focusOnHash && window.location.hash === "#ajouter") input.current?.focus();
  }, [focusOnHash]);
  return (
    <form
      id="ajouter"
      className="quick-add"
      onSubmit={submitHandler(async (data, form) => {
        let created = true;
        const ok = await run(async () => {
          created = (await api<{ created: boolean }>("/api/homestead/trouvailles", { body: { input: text(data.get("input")) } })).created;
        });
        if (!ok) return;
        form.reset();
        setNotice(
          created ? "Ajoutée à « À trier » : SYLAS lit le lien et Claude propose où la ranger." : "Ce lien est déjà dans tes trouvailles.",
        );
      })}
    >
      <label className="field" style={{ flex: 1 }}>
        <span>Une trouvaille pour la maison</span>
        <input
          ref={input}
          className="input"
          name="input"
          required
          maxLength={4000}
          autoComplete="off"
          placeholder="Colle un lien ou écris une idée : « un banc de pierre sous l'olivier »…"
        />
      </label>
      <button type="submit" className="btn primary" disabled={busy}>
        Ajouter
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

function Thumb({ find }: { find: Pick<FindView, "id" | "hasImage"> }) {
  if (!find.hasImage) return null;
  // L'image vient de SYLAS (gardée en base), jamais du site d'origine.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="find-thumb" src={`/api/homestead/trouvailles/${find.id}/image`} alt="" loading="lazy" />;
}

function SiteLink({ find }: { find: Pick<FindView, "url" | "site" | "title"> }) {
  if (!find.url) return null;
  return (
    <a className="tiny" href={find.url} rel="noreferrer noopener" target="_blank">
      {find.site ?? "ouvrir le lien"}
      <span className="sr"> (lien de « {find.title} », nouvel onglet)</span>
    </a>
  );
}

const PROPOSAL_STATE: Record<string, string> = {
  pending: "Claude prépare une proposition…",
  done: "Proposition de Claude : vérifie, corrige si besoin, puis range.",
  failed: "Pas de proposition : range-la toi-même.",
  skipped: "Range-la toi-même.",
};

/** Une trouvaille « à trier » : la proposition de Claude, pré-remplie, à valider. */
export function InboxCard({ find, choices }: { find: FindView; choices: FindChoices }) {
  const { busy, error, notice, run } = useAction();
  const p = find.proposal;
  const title = p?.title ?? find.title;
  return (
    <article className="find-card" aria-label={`À trier : ${title}`}>
      <Thumb find={find} />
      <div className="stack" style={{ gap: 8 }}>
        <div>
          <p className="find-title">{title}</p>
          {find.rawText && find.rawText !== find.url && <p className="tiny muted">« {find.rawText} »</p>}
          {p?.summary && <p className="tiny">{p.summary}</p>}
          <SiteLink find={find} />
          <p className="tiny muted">{PROPOSAL_STATE[find.proposalStatus] ?? ""}</p>
        </div>
        <form
          className="form-grid"
          onSubmit={submitHandler(async (data) => {
            await run(
              () =>
                api(`/api/homestead/trouvailles/${find.id}/valider`, {
                  body: {
                    title: text(data.get("title")) || undefined,
                    kind: optional(data.get("kind")) ?? undefined,
                    theme: optional(data.get("theme")),
                    spaceId: optional(data.get("spaceId")),
                    elementId: optional(data.get("elementId")),
                    status: text(data.get("status")) || "to_review",
                  },
                }),
              "Rangée.",
            );
          })}
        >
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            <span>Titre</span>
            <input className="input" name="title" defaultValue={title} maxLength={200} required />
          </label>
          <Select label="Sorte" name="kind" options={choices.kinds} value={p?.kind ?? ""} empty="Choisir…" />
          <Select label="Thème" name="theme" options={choices.themes} value={p?.theme ?? ""} empty="Sans thème" />
          <Select label="Espace" name="spaceId" options={choices.spaces} value={p?.spaceId ?? ""} empty="Aucun" />
          <Select label="Besoin" name="elementId" options={choices.elements} value={p?.elementId ?? ""} empty="Aucun" />
          <Select label="État" name="status" options={choices.statuses} value="to_review" />
          <div className="cluster" style={{ gridColumn: "1 / -1" }}>
            <button type="submit" className="btn primary small" disabled={busy}>
              Ranger<span className="sr"> : {title}</span>
            </button>
            <RemoveButton path={`/api/homestead/trouvailles/${find.id}`} label="Retirer" confirm={`Retirer « ${title} » ?`} />
          </div>
          <Feedback error={error} notice={notice} />
        </form>
      </div>
    </article>
  );
}

/** Une trouvaille rangée : ce qu'on sait d'elle, et « Modifier » pour tout changer. */
export function FindCard({
  find,
  choices,
  labels,
}: {
  find: FindView;
  choices: FindChoices;
  labels: { kind: string; status: string; theme: string; place: string };
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <article className="find-card" aria-label={find.title}>
      <Thumb find={find} />
      <div className="stack" style={{ gap: 6 }}>
        <div>
          <p className="find-title">{find.title}</p>
          <p className="tiny muted">
            {labels.kind} · {labels.status}
            {labels.theme ? ` · ${labels.theme}` : ""}
            {find.shelf ? ` › ${find.shelf}` : ""}
            {find.price !== null ? ` · ${find.price.toLocaleString("fr-BE")} €` : ""}
          </p>
          {labels.place && <p className="tiny">{labels.place}</p>}
          <SiteLink find={find} />
        </div>
        {find.notes && <p className="tiny find-notes">{find.notes}</p>}
        {(find.pros || find.cons) && (
          <ul className="list find-proscons">
            {find.pros?.split("\n").map((line) => (
              <li key={`p-${line}`} className="tiny">
                <span aria-hidden="true">✅ </span>
                <span className="sr">Pour : </span>
                {line}
              </li>
            ))}
            {find.cons?.split("\n").map((line) => (
              <li key={`c-${line}`} className="tiny">
                <span aria-hidden="true">❌ </span>
                <span className="sr">Contre : </span>
                {line}
              </li>
            ))}
          </ul>
        )}
        <details>
          <summary className="tiny">
            Modifier<span className="sr"> : {find.title}</span>
          </summary>
          <form
            className="form-grid"
            style={{ marginTop: 8 }}
            onSubmit={submitHandler(async (data) => {
              await run(
                () =>
                  api(`/api/homestead/trouvailles/${find.id}`, {
                    method: "PATCH",
                    body: {
                      title: text(data.get("title")),
                      kind: text(data.get("kind")),
                      status: text(data.get("status")),
                      theme: optional(data.get("theme")),
                      shelf: optional(data.get("shelf")),
                      spaceId: optional(data.get("spaceId")),
                      elementId: optional(data.get("elementId")),
                      url: optional(data.get("url")),
                      price: amount(data.get("price")),
                      pros: optional(data.get("pros")),
                      cons: optional(data.get("cons")),
                      notes: optional(data.get("notes")),
                    },
                  }),
                "Enregistrée.",
              );
            })}
          >
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span>Titre</span>
              <input className="input" name="title" defaultValue={find.title} maxLength={200} required />
            </label>
            <Select label="Sorte" name="kind" options={choices.kinds} value={find.kind} />
            <Select label="État" name="status" options={choices.statuses} value={find.status} />
            <Select label="Thème" name="theme" options={choices.themes} value={find.theme} empty="Sans thème" />
            <label className="field">
              <span>Rayon</span>
              <input className="input" name="shelf" defaultValue={find.shelf ?? ""} maxLength={80} />
            </label>
            <Select label="Espace" name="spaceId" options={choices.spaces} value={find.spaceId} empty="Aucun" />
            <Select label="Besoin" name="elementId" options={choices.elements} value={find.elementId} empty="Aucun" />
            <label className="field">
              <span>Prix en euros</span>
              <input className="input" name="price" inputMode="decimal" defaultValue={find.price ?? ""} />
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span>Lien</span>
              <input className="input mono" name="url" type="url" defaultValue={find.url ?? ""} maxLength={1000} />
            </label>
            <label className="field">
              <span>Pour (une ligne par point)</span>
              <textarea className="textarea" name="pros" defaultValue={find.pros ?? ""} maxLength={2000} rows={3} />
            </label>
            <label className="field">
              <span>Contre (une ligne par point)</span>
              <textarea className="textarea" name="cons" defaultValue={find.cons ?? ""} maxLength={2000} rows={3} />
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span>Notes</span>
              <textarea className="textarea" name="notes" defaultValue={find.notes ?? ""} maxLength={5000} rows={3} />
            </label>
            <div className="cluster" style={{ gridColumn: "1 / -1" }}>
              <button type="submit" className="btn small primary" disabled={busy}>
                Enregistrer<span className="sr"> : {find.title}</span>
              </button>
              <RemoveButton path={`/api/homestead/trouvailles/${find.id}`} label="Retirer" confirm={`Retirer « ${find.title} » ?`} />
            </div>
            <Feedback error={error} notice={notice} />
          </form>
        </details>
      </div>
    </article>
  );
}
