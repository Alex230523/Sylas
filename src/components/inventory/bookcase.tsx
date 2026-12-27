"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BOOK_GENRE_IDS, BOOK_GENRES, shelfName } from "@/domains/inventory/library-format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { IsbnScanner } from "./isbn-scanner";
import { SameBook, type SameBookQuestion } from "./same-book";
import type { SceneShelf, ShelfScene } from "./shelf-scene";

/**
 * Un meuble de près (lot 12, ADR 0039) : la vue 3D de ses étagères, et la même
 * chose en liste (lisible au clavier et au lecteur d'écran). Lot 12B : les
 * objets s'y rangent comme les livres, et une table, un siège ou un lit n'ont
 * que leur dessus. Choisir un livre
 * (clic dans la vue ou dans la liste) ouvre sa fiche de rangement : déplacer
 * vers une autre étagère, à un rang précis, ou retirer. Glisser un dos dans la
 * vue fait la même chose. Le mode « Je range cette étagère » pose chaque livre
 * scanné au bout de l'étagère choisie.
 */
export type BookcaseBook = {
  id: string;
  /** Lot 12B : un objet se range comme un livre (sa largeur compte). */
  kind: "book" | "object";
  category: string | null;
  depthCm: number | null;
  fragile: boolean;
  title: string;
  authors: string[];
  genre: string | null;
  thicknessMm: number;
  heightCm: number;
  spineColor: string | null;
  hasCover: boolean;
};
export type BookcaseShelf = {
  id: string;
  col: number;
  row: number;
  widthCm: number;
  heightCm: number;
  depthCm: number;
  genre: string | null;
  books: BookcaseBook[];
  fill: { usedMm: number; capacityMm: number; overflowMm: number; tooTall: number };
};
type Target = { id: string; label: string };

export function Bookcase({
  furniture,
  shelves,
  targets,
  site,
}: {
  furniture: { id: string; name: string; w: number; h: number; d: number; surface: boolean };
  shelves: BookcaseShelf[];
  /** Toutes les étagères de la maison, pour déplacer un livre ailleurs. */
  targets: Target[];
  site: "home" | "homestead";
}) {
  const { busy, error, notice, run } = useAction();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [webgl, setWebgl] = useState<"loading" | "ok" | "none">("loading");
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ShelfScene | null>(null);
  const columns = Math.max(1, ...shelves.map((s) => s.col + 1));
  const selected =
    shelves.flatMap((s) => s.books.map((b, i) => ({ ...b, shelf: s, position: i }))).find((b) => b.id === selectedId) ?? null;

  const move = (bookId: string, shelfId: string, position: number | null) =>
    run(() => api("/api/inventaire/rangement", { body: { itemId: bookId, shelfId, position } }), "Déplacé.");
  const handlers = useRef({ onSelect: (_id: string | null) => {}, onMove: (_b: string, _s: string, _p: number) => {} });
  // La scène appelle toujours la dernière version des gestionnaires (pas de scène recréée à chaque rendu).
  const latest: typeof handlers.current = { onSelect: (id) => setSelectedId(id), onMove: (b, s, p) => void move(b, s, p) };
  useEffect(() => {
    handlers.current = latest;
  });

  useEffect(() => {
    let disposed = false;
    void import("./shelf-scene").then(({ ShelfScene, webglAvailable }) => {
      if (disposed || !stageRef.current) return;
      if (!webglAvailable()) {
        setWebgl("none");
        return;
      }
      sceneRef.current = new ShelfScene(stageRef.current, {
        onSelect: (id) => handlers.current.onSelect(id),
        onMove: (b, s, p) => handlers.current.onMove(b, s, p),
      });
      setWebgl("ok");
    });
    return () => {
      disposed = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (webgl !== "ok" || !sceneRef.current) return;
    const sceneShelves: SceneShelf[] = shelves.map((s) => ({
      ...s,
      books: s.books.map((b) => ({
        id: b.id,
        kind: b.kind,
        title: b.title,
        thicknessMm: b.thicknessMm,
        heightCm: b.heightCm,
        depthCm: b.depthCm,
        color: b.spineColor,
        hasPhoto: b.kind === "object" && b.hasCover,
      })),
    }));
    sceneRef.current.update({ furniture, surface: furniture.surface, shelves: sceneShelves, selectedId });
  }, [webgl, furniture, shelves, selectedId]);

  useSpineColors(shelves.flatMap((s) => s.books).filter((b) => b.kind === "book"));
  const shelfLabel = (s: { col: number; row: number }) => shelfName(s, columns, furniture.surface);

  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      <div className="bookcase">
        <div className="bookcase-stage-wrap">
          <div className="bookcase-stage" ref={stageRef} role="img" aria-label={`Vue 3D de ${furniture.name} et de ce qui y est rangé`}>
            {webgl === "none" && (
              <p className="plan-fallback">Ce navigateur n&apos;affiche pas la 3D : la liste ci-dessous reste utilisable.</p>
            )}
            {webgl === "loading" && <p className="plan-fallback tiny muted">Chargement de la vue 3D…</p>}
          </div>
          <div className="plan-tools bookcase-tools" role="group" aria-label="Caméra">
            <button type="button" className="tool" onClick={() => sceneRef.current?.frameAll()}>
              De face
            </button>
            <button type="button" className="tool" aria-label="Rapprocher" onClick={() => sceneRef.current?.zoom(0.8)}>
              +
            </button>
            <button type="button" className="tool" aria-label="Éloigner" onClick={() => sceneRef.current?.zoom(1.25)}>
              −
            </button>
          </div>
        </div>
        <aside className="bookcase-side panel" aria-label="Livre ou objet choisi">
          {selected ? (
            <div className="stack" style={{ gap: 8 }}>
              <h2 className="plan-side-sub">{selected.title}</h2>
              <p className="tiny muted">
                {selected.kind === "object"
                  ? `${selected.category ?? "Objet"}${selected.fragile ? " · fragile" : ""}`
                  : selected.authors.join(", ") || "Auteur inconnu"}{" "}
                · {shelfLabel(selected.shelf)}, rang {selected.position + 1}
                {selected.genre ? ` · ${BOOK_GENRES[selected.genre as keyof typeof BOOK_GENRES]}` : ""}
              </p>
              <form
                className="stack"
                style={{ gap: 6 }}
                onSubmit={submitHandler(async (data) => {
                  const rank = Number(String(data.get("rank") ?? "").trim());
                  await move(selected.id, String(data.get("shelfId")), Number.isInteger(rank) && rank >= 1 ? rank - 1 : null);
                })}
              >
                <label className="field">
                  <span>Déplacer vers</span>
                  <select className="select" name="shelfId" defaultValue={selected.shelf.id} key={selected.id}>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Rang (1 = tout à gauche ; vide : au bout)</span>
                  <input className="input" name="rank" inputMode="numeric" key={`${selected.id}-rank`} />
                </label>
                <div className="cluster" style={{ gap: 6 }}>
                  <button type="submit" className="btn small primary" disabled={busy}>
                    Déplacer
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await run(
                          () => api("/api/inventaire/rangement", { method: "DELETE", body: { itemId: selected.id, site } }),
                          "Retiré de l'étagère (à ranger).",
                        )
                      )
                        setSelectedId(null);
                    }}
                  >
                    Retirer de l&apos;étagère
                  </button>
                  <Link
                    className="btn small"
                    href={selected.kind === "object" ? `/inventaire/objets/${selected.id}` : `/inventaire/livres/${selected.id}`}
                  >
                    {selected.kind === "object" ? "Fiche de l'objet" : "Fiche du livre"}
                  </Link>
                </div>
              </form>
            </div>
          ) : (
            <p className="tiny muted">
              Choisis un livre ou un objet (dans la vue ou la liste) pour le déplacer. Tu peux aussi le glisser dans la vue.
            </p>
          )}
        </aside>
      </div>

      {!furniture.surface && <ShelfScan furnitureId={furniture.id} shelves={shelves} columns={columns} />}

      <section className="stack" aria-labelledby="etageres-titre">
        <h2 id="etageres-titre" className="plan-side-title">
          {furniture.surface ? "Dessus" : "Étagères"}
        </h2>
        {shelves.map((s) => (
          <ShelfBlock
            key={s.id}
            shelf={s}
            name={shelfLabel(s)}
            surface={furniture.surface}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        ))}
      </section>
    </div>
  );
}

function ShelfBlock({
  shelf,
  name,
  surface,
  selectedId,
  onSelect,
}: {
  shelf: BookcaseShelf;
  name: string;
  surface: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { busy, error, run } = useAction();
  const percent = shelf.fill.capacityMm ? Math.round((shelf.fill.usedMm / shelf.fill.capacityMm) * 100) : 0;
  return (
    <article className="panel stack" style={{ gap: 8 }} aria-label={name}>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <h3 className="plan-side-sub" style={{ margin: 0 }}>
          {name}
        </h3>
        <span className="tiny muted mono">
          {shelf.widthCm} × {shelf.heightCm} cm · {Math.round(shelf.fill.usedMm / 10)} / {Math.round(shelf.fill.capacityMm / 10)} cm (
          {percent} %)
        </span>
        {!surface && (
          <label className="plan-inline">
            <span>Genre</span>
            <select
              className="select"
              aria-label={`Genre de ${name}`}
              defaultValue={shelf.genre ?? ""}
              disabled={busy}
              onChange={(e) =>
                void run(() => api(`/api/inventaire/etageres/${shelf.id}`, { method: "PATCH", body: { genre: e.target.value || null } }))
              }
            >
              <option value="">Libre</option>
              {BOOK_GENRE_IDS.map((g) => (
                <option key={g} value={g}>
                  {BOOK_GENRES[g]}
                </option>
              ))}
            </select>
          </label>
        )}
        <form
          className="plan-inline"
          onSubmit={submitHandler(async (data) => {
            const value = Number(String(data.get("height") ?? "").replace(",", "."));
            if (value > 0) await run(() => api(`/api/inventaire/etageres/${shelf.id}`, { method: "PATCH", body: { heightCm: value } }));
          })}
        >
          <label className="plan-inline">
            <span>{surface ? "Hauteur libre (cm)" : "Hauteur (cm)"}</span>
            <input className="input" name="height" inputMode="decimal" defaultValue={String(shelf.heightCm)} style={{ width: 72 }} />
          </label>
          <button type="submit" className="btn small" disabled={busy}>
            OK<span className="sr"> : hauteur de {name}</span>
          </button>
        </form>
      </div>
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
      {(shelf.fill.overflowMm > 0 || shelf.fill.tooTall > 0) && (
        <p className="tiny" data-tone="warning">
          {shelf.fill.overflowMm > 0 && `Déborde de ${Math.round(shelf.fill.overflowMm / 10)} cm. `}
          {shelf.fill.tooTall > 0 && `${shelf.fill.tooTall} livre(s) ou objet(s) plus haut(s) que l'étagère.`}
        </p>
      )}
      {shelf.books.length === 0 ? (
        <p className="tiny muted">Vide.</p>
      ) : (
        <ol className="bookcase-list">
          {shelf.books.map((b) => (
            <li key={b.id}>
              <button type="button" className="lnk" aria-pressed={selectedId === b.id} onClick={() => onSelect(b.id)}>
                {b.title}
              </button>
              <span className="tiny muted"> · {b.kind === "object" ? (b.category ?? "objet") : (b.authors[0] ?? "auteur inconnu")}</span>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

type ScanResult =
  | { found: true; id: string; title: string; created: boolean; position: number; overflowMm: number; tooTall: boolean }
  | ({ found: false; reason: "maybe_duplicate" } & SameBookQuestion)
  | { found: false; isbn13: string; reason: "unknown" | "unavailable" | "disabled" };

/** « Je range cette étagère » : scanner de gauche à droite ; chaque livre se pose au bout. */
function ShelfScan({ furnitureId, shelves, columns }: { furnitureId: string; shelves: BookcaseShelf[]; columns: number }) {
  const router = useRouter();
  const [shelfId, setShelfId] = useState(shelves[0]?.id ?? "");
  const [log, setLog] = useState<{ text: string; tone?: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState<SameBookQuestion | null>(null);
  const add = async (isbn: string, answer: { attachTo: string } | { newBook: true } | null = null) => {
    if (!shelfId || busy) return;
    setBusy(true);
    try {
      const r = await api<ScanResult>("/api/inventaire/rangement/scan", { body: { shelfId, isbn, ...answer } });
      setQuestion(null);
      if (!r.found && r.reason === "maybe_duplicate") {
        // Le scan s'arrête le temps de répondre : le livre suivant attendra.
        setQuestion(r);
        return;
      }
      const entry = r.found
        ? {
            text: `${r.title} → rang ${r.position + 1}${r.created ? " (ajouté à la bibliothèque)" : ""}${r.overflowMm ? ` · l'étagère déborde de ${Math.round(r.overflowMm / 10)} cm` : ""}${r.tooTall ? " · trop haut pour cette étagère" : ""}`,
            tone: r.overflowMm || r.tooTall ? "warning" : undefined,
          }
        : { text: `${isbn} : livre inconnu d'Open Library, ajoute-le d'abord dans Livres.`, tone: "warning" };
      setLog((list) => [entry, ...list].slice(0, 12));
      router.refresh();
    } catch (e) {
      setLog((list) => [{ text: (e as Error).message, tone: "critical" }, ...list].slice(0, 12));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="panel" id={`scan-${furnitureId}`}>
      <summary>Je range une étagère (scanner de gauche à droite)</summary>
      <div className="stack" style={{ gap: 8, marginTop: 8 }}>
        <label className="field">
          <span>Étagère</span>
          <select className="select" value={shelfId} onChange={(e) => setShelfId(e.target.value)}>
            {shelves.map((s) => (
              <option key={s.id} value={s.id}>
                {shelfName(s, columns)}
              </option>
            ))}
          </select>
        </label>
        <form
          className="cluster"
          style={{ gap: 6, alignItems: "flex-end" }}
          onSubmit={submitHandler(async (data, form) => {
            const isbn = String(data.get("isbn") ?? "").trim();
            if (isbn) await add(isbn);
            form.reset();
          })}
        >
          <label className="field">
            <span>ISBN</span>
            <input className="input" name="isbn" inputMode="numeric" autoComplete="off" maxLength={20} />
          </label>
          <button type="submit" className="btn small" disabled={busy}>
            Poser au bout
          </button>
        </form>
        <IsbnScanner onIsbn={(isbn) => void add(isbn)} />
        {question && <SameBook question={question} busy={busy} onAnswer={(answer) => void add(question.isbn13, answer)} />}
        {log.length > 0 && (
          <ul className="list" aria-live="polite" style={{ gap: 4 }}>
            {log.map((l, i) => (
              <li key={i} className="tiny" data-tone={l.tone}>
                {l.text}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

/**
 * Couleur des dos : le navigateur lit chaque couverture (servie par SYLAS),
 * la réduit à un pixel et en garde la teinte moyenne, une fois par livre.
 */
function useSpineColors(books: BookcaseBook[]) {
  const router = useRouter();
  const missing = books
    .filter((b) => b.hasCover && !b.spineColor)
    .map((b) => b.id)
    .slice(0, 40);
  const key = missing.join(",");
  useEffect(() => {
    if (!key || typeof createImageBitmap === "undefined") return;
    let cancelled = false;
    void (async () => {
      const colors: { id: string; color: string }[] = [];
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      for (const id of key.split(",")) {
        try {
          const response = await fetch(`/api/inventaire/livres/${id}/couverture`);
          if (!response.ok) continue;
          const bitmap = await createImageBitmap(await response.blob());
          ctx.drawImage(bitmap, 0, 0, 1, 1);
          bitmap.close();
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
          colors.push({ id, color: `#${[r, g, b].map((v) => (v ?? 0).toString(16).padStart(2, "0")).join("")}` });
        } catch {
          // Une couverture illisible garde la couleur de secours.
        }
        if (cancelled) return;
      }
      if (colors.length && !cancelled) {
        await api("/api/inventaire/livres/couleurs", { body: { colors } }).catch(() => undefined);
        router.refresh();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, router]);
}
