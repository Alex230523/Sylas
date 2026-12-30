"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api, upload } from "../use-api";
import { bindingOptions, bookGenreOptions } from "./choices";
import { IsbnScanner } from "./isbn-scanner";
import { SameBook, type SameBookQuestion } from "./same-book";

/**
 * Formulaires de l'Inventaire (lot 8) : livres (scan, ISBN, à la main),
 * objets, couverture et photo, prêts, wishlist, facture et achat reliés.
 */
export type Option = { id: string; label: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const amount = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};
const integer = (value: FormDataEntryValue | null) => (text(value) ? Number(text(value)) : null);

export function Select({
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

// ── Livres ───────────────────────────────────────────────────────────────

type ScanResult =
  | { found: true; created: boolean; id: string; title: string }
  | { found: false; isbn13: string; reason: "unknown" | "unavailable" | "disabled" }
  | ({ found: false; reason: "maybe_duplicate" } & SameBookQuestion);

const NOT_FOUND: Record<string, string> = {
  unknown: "Open Library ne connaît pas ce livre : complète la fiche.",
  unavailable: "Open Library ne répond pas : complète la fiche (ou réessaie plus tard).",
  disabled: "La recherche en ligne est coupée : complète la fiche.",
};

/** Ajouter un livre : scanner, taper l'ISBN, ou remplir la fiche à la main. */
export function BookAdd({ statuses, formats }: { statuses: Option[]; formats: Option[] }) {
  const router = useRouter();
  const [manual, setManual] = useState<{ isbn: string; reason: string } | null>(null);
  const [question, setQuestion] = useState<SameBookQuestion | null>(null);
  const [isbn, setIsbn] = useState("");
  const [status, setStatus] = useState("to_read");
  const { busy, error, notice, run, setNotice } = useAction();

  const lookup = async (value: string, answer: { attachTo: string } | { newBook: true } | null = null) => {
    // Le message « déjà là » se pose après `run`, qui remet le sien (vide) à la fin de l'action.
    let already = "";
    await run(async () => {
      const result = await api<ScanResult>("/api/inventaire/livres/isbn", { body: { isbn: value, status, ...answer } });
      setQuestion(null);
      if (result.found) {
        setManual(null);
        setIsbn("");
        if (result.created || (answer && "attachTo" in answer)) router.push(`/inventaire/livres/${result.id}`);
        else already = `Déjà dans la bibliothèque : « ${result.title} ».`;
      } else if (result.reason === "maybe_duplicate") {
        setQuestion(result);
      } else {
        setManual({ isbn: result.isbn13, reason: NOT_FOUND[result.reason]! });
      }
    });
    if (already) setNotice(already);
  };

  return (
    <div className="stack">
      <IsbnScanner
        onIsbn={(code) => {
          setIsbn(code);
          void lookup(code);
        }}
      />
      <form
        className="form-grid"
        onSubmit={submitHandler(async () => {
          await lookup(isbn);
        })}
      >
        <label className="field">
          <span>ISBN</span>
          <input
            className="input mono"
            name="isbn"
            inputMode="numeric"
            autoComplete="off"
            required
            maxLength={20}
            value={isbn}
            onChange={(e) => setIsbn(e.target.value)}
            placeholder="978…"
          />
        </label>
        <label className="field">
          <span>État</span>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            {statuses.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <div>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "Recherche…" : "Ajouter par l'ISBN"}
          </button>
        </div>
      </form>
      <Feedback error={error} notice={notice} />
      {question && <SameBook question={question} busy={busy} onAnswer={(answer) => void lookup(question.isbn13, answer)} />}
      {manual && <p className="tiny warn">{manual.reason}</p>}
      <details open={Boolean(manual)}>
        <summary className="tiny">Sans ISBN : remplir la fiche à la main</summary>
        <BookManual key={manual?.isbn ?? "vide"} isbn={manual?.isbn ?? ""} status={status} statuses={statuses} formats={formats} />
      </details>
    </div>
  );
}

function BookManual({ isbn, status, statuses, formats }: { isbn: string; status: string; statuses: Option[]; formats: Option[] }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <form
      className="form-grid"
      style={{ marginTop: 8 }}
      onSubmit={submitHandler(async (data) => {
        await run(async () => {
          const { id } = await api<{ id: string }>("/api/inventaire/livres", {
            body: {
              title: text(data.get("title")),
              authors: text(data.get("authors"))
                .split(/[,;]/)
                .map((a) => a.trim())
                .filter(Boolean),
              isbn: optional(data.get("isbn")),
              publisher: optional(data.get("publisher")),
              pages: integer(data.get("pages")),
              status: text(data.get("status")),
              format: text(data.get("format")),
            },
          });
          router.push(`/inventaire/livres/${id}`);
        });
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Titre</span>
        <input className="input" name="title" required maxLength={300} />
      </label>
      <label className="field">
        <span>Auteurs (séparés par des virgules)</span>
        <input className="input" name="authors" maxLength={1000} />
      </label>
      <label className="field">
        <span>ISBN (facultatif)</span>
        <input className="input mono" name="isbn" defaultValue={isbn} maxLength={20} inputMode="numeric" />
      </label>
      <label className="field">
        <span>Éditeur (facultatif)</span>
        <input className="input" name="publisher" maxLength={200} />
      </label>
      <label className="field">
        <span>Pages (facultatif)</span>
        <input className="input" name="pages" type="number" min={1} max={100000} />
      </label>
      <Select label="État du livre" name="status" options={statuses} value={status} />
      <Select label="Format" name="format" options={formats} value="paper" />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter le livre
        </button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

export type BookEditValues = {
  id: string;
  title: string;
  authors: string[];
  isbn13: string | null;
  publisher: string | null;
  publishedYear: number | null;
  pages: number | null;
  format: string;
  status: string;
  rating: number | null;
  startedOn: string | null;
  finishedOn: string | null;
  shelf: string | null;
  notes: string | null;
  /** Lot 12 : genre, reliure et mesures (vides : estimées). */
  genre: string | null;
  binding: string;
  heightCm: number | null;
  thicknessMm: number | null;
};

const decimal = (value: FormDataEntryValue | null) => (text(value) ? Number(text(value).replace(",", ".")) : null);

export function BookEdit({ book, statuses, formats }: { book: BookEditValues; statuses: Option[]; formats: Option[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api(`/api/inventaire/livres/${book.id}`, {
              method: "PATCH",
              body: {
                title: text(data.get("title")),
                authors: text(data.get("authors"))
                  .split(/[,;]/)
                  .map((a) => a.trim())
                  .filter(Boolean),
                isbn: optional(data.get("isbn")),
                publisher: optional(data.get("publisher")),
                publishedYear: integer(data.get("publishedYear")),
                pages: integer(data.get("pages")),
                format: text(data.get("format")),
                status: text(data.get("status")),
                rating: integer(data.get("rating")),
                startedOn: optional(data.get("startedOn")),
                finishedOn: optional(data.get("finishedOn")),
                shelf: optional(data.get("shelf")),
                notes: optional(data.get("notes")),
                genre: optional(data.get("genre")),
                binding: text(data.get("binding")),
                heightCm: decimal(data.get("heightCm")),
                thicknessMm: decimal(data.get("thicknessMm")),
              },
            }),
          "Livre enregistré.",
        );
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Titre</span>
        <input className="input" name="title" required maxLength={300} defaultValue={book.title} />
      </label>
      <label className="field">
        <span>Auteurs (séparés par des virgules)</span>
        <input className="input" name="authors" maxLength={1000} defaultValue={book.authors.join(", ")} />
      </label>
      <Select label="État du livre" name="status" options={statuses} value={book.status} />
      <Select
        label="Ma note"
        name="rating"
        options={[1, 2, 3, 4, 5].map((n) => ({ id: String(n), label: `${n} / 5` }))}
        value={book.rating === null ? "" : String(book.rating)}
        empty="—"
      />
      <Select label="Format" name="format" options={formats} value={book.format} />
      <label className="field">
        <span>Commencé le</span>
        <input className="input" name="startedOn" type="date" defaultValue={book.startedOn ?? ""} />
      </label>
      <label className="field">
        <span>Fini le</span>
        <input className="input" name="finishedOn" type="date" defaultValue={book.finishedOn ?? ""} />
      </label>
      <Select label="Genre" name="genre" options={bookGenreOptions} value={book.genre} empty="Pas encore choisi" />
      <Select label="Reliure (donne la hauteur)" name="binding" options={bindingOptions} value={book.binding} />
      <label className="field">
        <span>Hauteur (cm, vide : d&apos;après la reliure)</span>
        <input className="input" name="heightCm" inputMode="decimal" defaultValue={book.heightCm ?? ""} />
      </label>
      <label className="field">
        <span>Épaisseur (mm, vide : d&apos;après les pages)</span>
        <input className="input" name="thicknessMm" inputMode="decimal" defaultValue={book.thicknessMm ?? ""} />
      </label>
      <label className="field">
        <span>Repère libre (facultatif)</span>
        <input className="input" name="shelf" maxLength={100} defaultValue={book.shelf ?? ""} placeholder="Salon, étagère du haut" />
      </label>
      <label className="field">
        <span>ISBN</span>
        <input className="input mono" name="isbn" maxLength={20} defaultValue={book.isbn13 ?? ""} />
      </label>
      <label className="field">
        <span>Éditeur</span>
        <input className="input" name="publisher" maxLength={200} defaultValue={book.publisher ?? ""} />
      </label>
      <label className="field">
        <span>Année de parution</span>
        <input className="input" name="publishedYear" type="number" min={1000} max={2100} defaultValue={book.publishedYear ?? ""} />
      </label>
      <label className="field">
        <span>Pages</span>
        <input className="input" name="pages" type="number" min={1} max={100000} defaultValue={book.pages ?? ""} />
      </label>
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Notes (facultatif)</span>
        <textarea className="input" name="notes" rows={3} maxLength={5000} defaultValue={book.notes ?? ""} />
      </label>
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer le livre
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Statut en un clic depuis une liste (« Je commence », « Fini »). */
export function BookStatusButton({ id, status, label, title }: { id: string; status: string; label: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/inventaire/livres/${id}`, { method: "PATCH", body: { status } }))}
      >
        {label}
        <span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

// ── Images ───────────────────────────────────────────────────────────────

/** Couverture d'un livre ou photo d'un objet : choisir un fichier (ou prendre une photo sur l'iPhone). */
export function ImageUpload({ path, label, hasImage }: { path: string; label: string; hasImage: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label className="field">
        <span>{label}</span>
        <input
          className="input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const form = new FormData();
            form.append("fichier", file);
            void run(() => upload(path, form), "Image enregistrée.");
            e.target.value = "";
          }}
        />
      </label>
      {hasImage && (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api(path, { method: "DELETE" }), "Image retirée.")}
        >
          Retirer l&apos;image
        </button>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}

// ── Objets ───────────────────────────────────────────────────────────────

export type ObjectValues = {
  id?: string;
  name: string;
  notes: string | null;
  category: string;
  categoryId: string | null;
  widthCm: number | null;
  heightCm: number | null;
  depthCm: number | null;
  fragile: boolean;
  room: string | null;
  collection: string | null;
  brand: string | null;
  model: string | null;
  serial: string | null;
  quantity: number;
  purchasedOn: string | null;
  price: number | null;
  value: number | null;
  warrantyUntil: string | null;
};

/** Catégories à deux niveaux (lot 12B) : un groupe par catégorie, ses sous-catégories dedans. */
export type CategoryGroup = { id: string; label: string; children: Option[] };

export function CategorySelect({
  groups,
  value,
  name = "categoryId",
  label = "Catégorie",
}: {
  groups: CategoryGroup[];
  value?: string | null;
  name?: string;
  label?: string;
}) {
  const fallback = groups.find((g) => g.label === "Autre")?.id ?? groups[0]?.id ?? "";
  return (
    <label className="field">
      <span>{label}</span>
      {/* Un nom court : sans lui, le menu porterait le texte de toutes ses options. */}
      <select className="select" name={name} defaultValue={value ?? fallback} aria-label={label}>
        {groups.map((g) =>
          g.children.length ? (
            <optgroup key={g.id} label={g.label}>
              <option value={g.id}>{g.label} (sans précision)</option>
              {g.children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </optgroup>
          ) : (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ),
        )}
      </select>
    </label>
  );
}

export function ObjectForm({
  object,
  categories,
  rooms,
  collections,
}: {
  object?: ObjectValues;
  categories: CategoryGroup[];
  rooms: string[];
  collections: string[];
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const editing = Boolean(object?.id);
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: text(data.get("name")),
          notes: optional(data.get("notes")),
          categoryId: optional(data.get("categoryId")),
          widthCm: amount(data.get("widthCm")),
          heightCm: amount(data.get("heightCm")),
          depthCm: amount(data.get("depthCm")),
          fragile: data.get("fragile") === "on",
          room: optional(data.get("room")),
          collection: optional(data.get("collection")),
          brand: optional(data.get("brand")),
          model: optional(data.get("model")),
          serial: optional(data.get("serial")),
          quantity: integer(data.get("quantity")) ?? 1,
          purchasedOn: optional(data.get("purchasedOn")),
          price: amount(data.get("price")),
          value: amount(data.get("value")),
          warrantyUntil: optional(data.get("warrantyUntil")),
        };
        if (editing) {
          await run(() => api(`/api/inventaire/objets/${object!.id}`, { method: "PATCH", body }), "Objet enregistré.");
        } else {
          const ok = await run(async () => {
            const { id } = await api<{ id: string }>("/api/inventaire/objets", { body });
            router.push(`/inventaire/objets/${id}`);
          });
          if (ok) form.reset();
        }
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Objet</span>
        <input className="input" name="name" required maxLength={200} defaultValue={object?.name} placeholder="Perceuse-visseuse" />
      </label>
      <CategorySelect groups={categories} value={object?.categoryId} />
      <label className="field">
        <span>Pièce (facultatif)</span>
        <input
          className="input"
          name="room"
          list="inventaire-pieces"
          maxLength={100}
          defaultValue={object?.room ?? ""}
          placeholder="Garage"
        />
        <datalist id="inventaire-pieces">
          {rooms.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </label>
      <label className="field">
        <span>Collection (facultatif)</span>
        <input
          className="input"
          name="collection"
          list="inventaire-collections"
          maxLength={100}
          defaultValue={object?.collection ?? ""}
          placeholder="Vinyles"
        />
        <datalist id="inventaire-collections">
          {collections.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label className="field">
        <span>Marque (facultatif)</span>
        <input className="input" name="brand" maxLength={100} defaultValue={object?.brand ?? ""} />
      </label>
      <label className="field">
        <span>Modèle (facultatif)</span>
        <input className="input" name="model" maxLength={200} defaultValue={object?.model ?? ""} />
      </label>
      <label className="field">
        <span>Numéro de série (facultatif)</span>
        <input className="input mono" name="serial" maxLength={200} defaultValue={object?.serial ?? ""} />
      </label>
      <label className="field">
        <span>Quantité</span>
        <input className="input" name="quantity" type="number" min={1} max={100000} defaultValue={object?.quantity ?? 1} />
      </label>
      <label className="field">
        <span>Acheté le (facultatif)</span>
        <input className="input" name="purchasedOn" type="date" defaultValue={object?.purchasedOn ?? ""} />
      </label>
      <label className="field">
        <span>Prix d&apos;achat en euros (facultatif)</span>
        <input className="input" name="price" inputMode="decimal" defaultValue={object?.price ?? ""} />
      </label>
      <label className="field">
        <span>Valeur pour l&apos;assurance en euros (facultatif)</span>
        <input className="input" name="value" inputMode="decimal" defaultValue={object?.value ?? ""} />
      </label>
      <label className="field">
        <span>Garantie jusqu&apos;au (facultatif)</span>
        <input className="input" name="warrantyUntil" type="date" defaultValue={object?.warrantyUntil ?? ""} />
      </label>
      <fieldset className="form-grid" style={{ gridColumn: "1 / -1" }}>
        <legend>Mesures en cm (facultatif : la place sur une étagère, le carton au déménagement)</legend>
        <label className="field">
          <span>Largeur</span>
          <input className="input" name="widthCm" inputMode="decimal" defaultValue={object?.widthCm ?? ""} />
        </label>
        <label className="field">
          <span>Hauteur</span>
          <input className="input" name="heightCm" inputMode="decimal" defaultValue={object?.heightCm ?? ""} />
        </label>
        <label className="field">
          <span>Profondeur</span>
          <input className="input" name="depthCm" inputMode="decimal" defaultValue={object?.depthCm ?? ""} />
        </label>
      </fieldset>
      <label className="cluster" style={{ gap: 6 }}>
        <input type="checkbox" name="fragile" defaultChecked={object?.fragile ?? false} />
        <span>Fragile (emballé seul au déménagement)</span>
      </label>
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Notes (facultatif)</span>
        <textarea className="input" name="notes" rows={2} maxLength={5000} defaultValue={object?.notes ?? ""} />
      </label>
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {editing ? "Enregistrer l'objet" : "Ajouter l'objet"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Relier un document des Documents (facture, garantie) ou une transaction d'achat. */
export function LinkPicker({
  path,
  field,
  options,
  label,
  button,
}: {
  path: string;
  field: string;
  options: Option[];
  label: string;
  button: string;
}) {
  const { busy, error, notice, run } = useAction();
  if (!options.length) return null;
  return (
    <form
      className="cluster"
      onSubmit={submitHandler(async (data) => {
        const id = text(data.get(field));
        if (id) await run(() => api(path, { body: { [field]: id } }), "Relié.");
      })}
    >
      <Select label={label} name={field} options={options} empty="—" />
      <button type="submit" className="btn small" disabled={busy}>
        {button}
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function UnlinkButton({ path, label }: { path: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => api(path, { method: "DELETE" }))}>
        Délier<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

// ── Prêts ────────────────────────────────────────────────────────────────

export function LoanForm({ itemId, people, today }: { itemId: string; people: Option[]; today: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/inventaire/prets", {
              body: {
                itemId,
                direction: text(data.get("direction")),
                personId: optional(data.get("personId")),
                personName: optional(data.get("personName")),
                lentOn: text(data.get("lentOn")) || undefined,
                dueOn: optional(data.get("dueOn")),
              },
            }),
          "Prêt noté.",
        );
      })}
    >
      <Select
        label="Sens"
        name="direction"
        options={[
          { id: "out", label: "Je le prête" },
          { id: "in", label: "On me le prête" },
        ]}
        value="out"
      />
      {people.length > 0 && <Select label="Personne (contacts)" name="personId" options={people} empty="—" />}
      <label className="field">
        <span>{people.length ? "Ou un nom" : "À qui"}</span>
        <input className="input" name="personName" maxLength={200} />
      </label>
      <label className="field">
        <span>Le</span>
        <input className="input" name="lentOn" type="date" defaultValue={today} />
      </label>
      <label className="field">
        <span>Retour prévu (rappel)</span>
        <input className="input" name="dueOn" type="date" />
      </label>
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Noter le prêt
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function LoanReturn({ loanId, label }: { loanId: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/inventaire/prets/${loanId}/retour`, { body: {} }))}
      >
        C&apos;est rendu<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

// ── Wishlist ─────────────────────────────────────────────────────────────

export type WishDraft = {
  id: string;
  name: string;
  price: number | null;
  url: string | null;
  priority: string;
  categories: string[];
  notes: string | null;
};

/** « sport, tech » → ["sport", "tech"] : les catégories se tapent séparées par des virgules. */
const categoryList = (value: FormDataEntryValue | null) =>
  text(value)
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean)
    .slice(0, 8);

/** Ajouter une envie, ou la modifier (`wish` donné). `known` : les catégories déjà utilisées, proposées à la frappe. */
export function WishForm({
  priorities,
  wish,
  known = [],
  onDone,
}: {
  priorities: Option[];
  wish?: WishDraft;
  known?: string[];
  onDone?: () => void;
}) {
  const { busy, error, notice, run } = useAction();
  const listId = `categories-${wish?.id ?? "nouvelle"}`;
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: text(data.get("name")),
          price: amount(data.get("price")),
          url: optional(data.get("url")),
          priority: text(data.get("priority")),
          categories: categoryList(data.get("categories")),
          notes: optional(data.get("notes")),
        };
        const ok = await run(
          () => (wish ? api(`/api/inventaire/envies/${wish.id}`, { method: "PATCH", body }) : api("/api/inventaire/envies", { body })),
          wish ? "Envie enregistrée." : "Envie ajoutée.",
        );
        if (ok && !wish) form.reset();
        if (ok) onDone?.();
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Envie</span>
        <input className="input" name="name" required maxLength={200} defaultValue={wish?.name} placeholder="Casque à réduction de bruit" />
      </label>
      <label className="field">
        <span>Prix en euros (facultatif)</span>
        <input className="input" name="price" inputMode="decimal" defaultValue={wish?.price ?? ""} />
      </label>
      <Select label="Priorité" name="priority" options={priorities} value={wish?.priority ?? "medium"} />
      <label className="field">
        <span>Catégories, séparées par des virgules (facultatif)</span>
        <input className="input" name="categories" maxLength={400} list={listId} defaultValue={wish?.categories.join(", ")} />
        <datalist id={listId}>
          {known.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label className="field">
        <span>Lien (facultatif)</span>
        <input className="input mono" name="url" type="url" maxLength={1000} defaultValue={wish?.url ?? ""} />
      </label>
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Notes (facultatif)</span>
        <textarea className="input" name="notes" rows={3} maxLength={5000} defaultValue={wish?.notes ?? ""} />
      </label>
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {wish ? "Enregistrer l'envie" : "Ajouter l'envie"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function WishObtain({ id, name, categories }: { id: string; name: string; categories: Option[] }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <details>
      <summary className="btn small">
        Je l&apos;ai<span className="sr"> : {name}</span>
      </summary>
      <form
        className="cluster"
        style={{ marginTop: 8 }}
        onSubmit={submitHandler(async (data) => {
          await run(async () => {
            const toInventory = data.get("toInventory") === "on";
            const { objectId } = await api<{ objectId: string | null }>(`/api/inventaire/envies/${id}/obtenue`, {
              body: { toInventory, category: text(data.get("category")) || "autre" },
            });
            if (objectId) router.push(`/inventaire/objets/${objectId}`);
          });
        })}
      >
        <label className="toggle">
          <input type="checkbox" name="toInventory" defaultChecked /> Ajouter à l&apos;inventaire
        </label>
        <Select label="Catégorie" name="category" options={categories} value="autre" />
        <button type="submit" className="btn small primary" disabled={busy}>
          Confirmer<span className="sr"> : {name}</span>
        </button>
        <Feedback error={error} />
      </form>
    </details>
  );
}

/** Retirer un livre, un objet ou une envie (journal d'audit). */
export function RemoveButton({ path, label, confirm, then }: { path: string; label: string; confirm: string; then?: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() =>
          window.confirm(confirm) &&
          void run(async () => {
            await api(path, { method: "DELETE" });
            if (then) router.push(then);
          })
        }
      >
        {label}
      </button>
      <Feedback error={error} />
    </>
  );
}
