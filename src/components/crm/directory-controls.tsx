"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  CARD_FIELD_LABELS,
  CARD_FIELDS,
  COLUMN_LABELS,
  DEFAULT_DIRECTORY_SETTINGS,
  LIST_COLUMNS,
  SORT_LABELS,
  type CardField,
  type DirectorySort,
  type ListColumn,
} from "@/domains/crm/catalog";
import { Avatar } from "../hud";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";
import { Dialog } from "../dialog";

/**
 * Commandes de l'annuaire (Communication V7, C3) : tri et affichage mémorisés, colonnes de la liste, champs des
 * cartes, nouvelle liste. Chaque choix est enregistré (une préférence, pas un réglage par visite) puis la page suit.
 */
export function DirectoryControls({
  sort,
  layout,
  columns,
  cardFields,
  search,
  sample,
}: {
  sort: DirectorySort;
  layout: "grid" | "list";
  columns: ListColumn[];
  cardFields: CardField[];
  /** L'adresse courante de l'annuaire, sans « tri » ni « affichage ». */
  search: string;
  /** Une vraie fiche pour l'aperçu des cartes, lu sur place. */
  sample: { name: string; job: string | null; values: Partial<Record<CardField, string>> } | null;
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [dialog, setDialog] = useState<"cards" | "columns" | null>(null);
  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(search);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    router.push(`/contacts?${next.toString()}`);
  };
  const save = (body: object, then?: () => void) =>
    void run(() => api("/api/contacts/annuaire", { body }), "", { refresh: false }).then((ok) => ok && then?.());

  return (
    <>
      <label className="field directory-sort">
        <span>Trier par</span>
        <select
          className="select"
          value={sort}
          onChange={(e) => {
            const value = e.target.value as DirectorySort;
            save({ sort: value }, () => go({ tri: value }));
          }}
        >
          {(Object.keys(SORT_LABELS) as DirectorySort[]).map((s) => (
            <option key={s} value={s}>
              {SORT_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <div className="segmented" role="group" aria-label="Affichage">
        {(["grid", "list"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={layout === value}
            disabled={busy}
            onClick={() => save({ layout: value }, () => go({ affichage: value === "grid" ? "grille" : "liste" }))}
          >
            {value === "grid" ? "Grille" : "Liste"}
          </button>
        ))}
      </div>
      {layout === "grid" ? (
        <button type="button" className="btn" onClick={() => setDialog("cards")}>
          Personnaliser les cartes
        </button>
      ) : (
        <button type="button" className="btn" onClick={() => setDialog("columns")}>
          Colonnes
        </button>
      )}
      <Feedback error={error} notice={notice} />
      <Dialog
        open={dialog === "cards"}
        onClose={() => setDialog(null)}
        title="Personnaliser les cartes"
        subtitle="Nom et fonction restent toujours"
      >
        <CardEditor
          initial={cardFields}
          sample={sample}
          busy={busy}
          onSave={(fields) => save({ cardFields: fields }, () => (setDialog(null), router.refresh()))}
          onReset={() => save({ reset: "cards" }, () => (setDialog(null), router.refresh()))}
        />
      </Dialog>
      <Dialog open={dialog === "columns"} onClose={() => setDialog(null)} title="Colonnes de la liste" subtitle="Le nom reste toujours">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            save({ listColumns: LIST_COLUMNS.filter((c) => data.has(c)) }, () => (setDialog(null), router.refresh()));
          }}
        >
          {LIST_COLUMNS.map((c) => (
            <label key={c} className="cluster">
              <input type="checkbox" name={c} defaultChecked={columns.includes(c)} /> {COLUMN_LABELS[c]}
            </label>
          ))}
          <div className="cluster">
            <button type="submit" className="btn primary" disabled={busy}>
              Enregistrer
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => save({ reset: "columns" }, () => (setDialog(null), router.refresh()))}
            >
              Revenir aux colonnes de départ
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

function CardEditor({
  initial,
  sample,
  busy,
  onSave,
  onReset,
}: {
  initial: CardField[];
  sample: { name: string; job: string | null; values: Partial<Record<CardField, string>> } | null;
  busy: boolean;
  onSave: (fields: CardField[]) => void;
  onReset: () => void;
}) {
  // Les champs cochés d'abord, dans leur ordre, puis les autres.
  const [order, setOrder] = useState<CardField[]>([...initial, ...CARD_FIELDS.filter((f) => !initial.includes(f))]);
  const [on, setOn] = useState<Set<CardField>>(new Set(initial));
  const move = (index: number, delta: number) =>
    setOrder((old) => {
      const next = [...old];
      const [item] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, item!);
      return next;
    });
  const shown = order.filter((f) => on.has(f));
  return (
    <div className="stack">
      <ol className="card-fields">
        {order.map((field, index) => (
          <li key={field} className="cluster">
            <label className="cluster grow">
              <input
                type="checkbox"
                checked={on.has(field)}
                onChange={(e) =>
                  setOn((old) => {
                    const next = new Set(old);
                    if (e.target.checked) next.add(field);
                    else next.delete(field);
                    return next;
                  })
                }
              />{" "}
              {CARD_FIELD_LABELS[field]}
            </label>
            <button
              type="button"
              className="btn small"
              aria-label={`Monter « ${CARD_FIELD_LABELS[field]} »`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              ↑
            </button>
            <button
              type="button"
              className="btn small"
              aria-label={`Descendre « ${CARD_FIELD_LABELS[field]} »`}
              disabled={index === order.length - 1}
              onClick={() => move(index, 1)}
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
      {sample && (
        <div className="person-card person-card-sample" aria-label="Aperçu de la carte">
          <div className="person-card-head">
            <Avatar name={sample.name} size={44} />
            <div className="person-card-id">
              <strong>{sample.name}</strong>
              {sample.job && <p className="tiny soft truncate">{sample.job}</p>}
            </div>
          </div>
          <div className="person-card-body">
            {shown.flatMap((f) =>
              sample.values[f]
                ? [
                    <p key={f} className="tiny truncate">
                      {sample.values[f]}
                    </p>,
                  ]
                : [],
            )}
          </div>
        </div>
      )}
      <div className="cluster">
        <button type="button" className="btn primary" disabled={busy} onClick={() => onSave(shown)}>
          Enregistrer
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onReset}>
          Restaurer l&apos;apparence initiale
        </button>
      </div>
      <p className="tiny muted">
        Par défaut : {DEFAULT_DIRECTORY_SETTINGS.cardFields.map((f) => CARD_FIELD_LABELS[f]).join(", ")}. Notes privées, adresse exacte et
        coordonnées bancaires ne sont jamais proposées.
      </p>
    </div>
  );
}

/** Bande des favoris : portraits de 48 px, défilement au doigt, au clavier et par flèches ; masquée si vide. */
export function FavoritesBand({
  favorites,
  back,
}: {
  favorites: { id: string; displayName: string; photo: string | null }[];
  back: string;
}) {
  const ref = useRef<HTMLUListElement>(null);
  if (!favorites.length) return null;
  const scroll = (delta: number) => ref.current?.scrollBy({ left: delta, behavior: "smooth" });
  return (
    <section className="favorites-band" aria-label="Favoris">
      <button type="button" className="btn small" aria-label="Favoris précédents" onClick={() => scroll(-240)}>
        ‹
      </button>
      <ul ref={ref}>
        {favorites.map((f) => (
          <li key={f.id}>
            <Link href={`/contacts/${f.id}?${back || "depuis=annuaire"}`}>
              <Avatar name={f.displayName} photo={f.photo} size={48} />
              <span className="tiny">{f.displayName}</span>
            </Link>
          </li>
        ))}
      </ul>
      <button type="button" className="btn small" aria-label="Favoris suivants" onClick={() => scroll(240)}>
        ›
      </button>
    </section>
  );
}

/** Nouvelle liste : manuelle (avec la sélection à venir) ou dynamique, avec son aperçu avant d'enregistrer. */
export function NewListButton({ projects, tags }: { projects: { id: string; label: string }[]; tags: string[] }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<{ count: number; sample: string[] } | null>(null);
  const ruleOf = (data: FormData) => {
    const conditions = [
      ...data.getAll("projet").map((value) => ({ field: "project", value })),
      ...data.getAll("etiquette").map((value) => ({ field: "tag", value })),
      ...data.getAll("canal").map((value) => ({ field: "channel", value })),
      ...(data.has("favori") ? [{ field: "favorite", value: true }] : []),
    ];
    return { match: data.get("combinaison") === "any" ? "any" : "all", conditions };
  };
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)}>
        Nouvelle liste
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Nouvelle liste"
        subtitle="Indépendante des projets ; la supprimer ne supprime aucun contact"
      >
        <form
          className="stack"
          onChange={() => setPreview(null)}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const kind = data.get("type") === "dynamic" ? "dynamic" : "manual";
            const body = { name: data.get("nom"), kind, ...(kind === "dynamic" ? { rule: ruleOf(data) } : {}) };
            void run(() => api("/api/contacts/listes", { body }), "Liste créée.").then((ok) => {
              if (ok) {
                setOpen(false);
                router.refresh();
              }
            });
          }}
        >
          <label className="field">
            <span>Nom</span>
            <input className="input" name="nom" required maxLength={80} />
          </label>
          <fieldset className="field-group">
            <legend className="lbl">Type</legend>
            <label className="cluster">
              <input type="radio" name="type" value="manual" defaultChecked /> Manuelle : tu choisis les personnes
            </label>
            <label className="cluster">
              <input type="radio" name="type" value="dynamic" /> Dynamique : une règle, recalculée à chaque ouverture
            </label>
          </fieldset>
          <fieldset className="field-group">
            <legend className="lbl">Règle (liste dynamique)</legend>
            <label className="field">
              <span>Combinaison</span>
              <select className="select" name="combinaison" defaultValue="all">
                <option value="all">Toutes les conditions (ET)</option>
                <option value="any">Au moins une condition (OU)</option>
              </select>
            </label>
            <div className="cluster">
              {projects.map((p) => (
                <label key={p.id} className="cluster">
                  <input type="checkbox" name="projet" value={p.id} /> Projet {p.label}
                </label>
              ))}
              {tags.slice(0, 20).map((t) => (
                <label key={t} className="cluster">
                  <input type="checkbox" name="etiquette" value={t} /> Étiquette {t}
                </label>
              ))}
              <label className="cluster">
                <input type="checkbox" name="canal" value="mail" /> A une adresse mail
              </label>
              <label className="cluster">
                <input type="checkbox" name="canal" value="phone" /> A un téléphone
              </label>
              <label className="cluster">
                <input type="checkbox" name="favori" /> Favori
              </label>
            </div>
            <button
              type="button"
              className="btn small"
              disabled={busy}
              onClick={(e) => {
                const rule = ruleOf(new FormData(e.currentTarget.form!));
                void run(async () => setPreview(await api("/api/contacts/listes/apercu", { body: rule })), "", { refresh: false });
              }}
            >
              Voir l&apos;aperçu
            </button>
            {preview && (
              <p className="tiny" role="status">
                {preview.count} personne{preview.count > 1 ? "s" : ""}
                {preview.sample.length ? ` : ${preview.sample.join(", ")}${preview.count > preview.sample.length ? "…" : ""}` : ""}
              </p>
            )}
          </fieldset>
          <button type="submit" className="btn primary" disabled={busy}>
            Créer la liste
          </button>
          <Feedback error={error} notice={notice} />
        </form>
      </Dialog>
    </>
  );
}
