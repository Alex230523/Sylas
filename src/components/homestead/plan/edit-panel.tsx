"use client";

import Link from "@/components/link";
import {
  catalog,
  FURNITURE_HOSTS,
  FURNITURE_STYLE_IDS,
  FURNITURE_STYLES,
  LINE_KINDS,
  lineKindsOf,
  MATERIALS,
  NETWORKS,
  NETWORK_IDS,
  PART_KINDS,
  ROOFS,
  levelName,
  type LineKind,
  type PartKind,
  type Site,
} from "@/domains/homestead/plan-format";
import { placeInParent, type BrushMode } from "@/domains/homestead/plan-geometry";
import type { PlanPart } from "@/domains/homestead/plan";
import type { PlanView } from "@/domains/homestead/plan-view";
import { submitHandler } from "../../forms";
import { api } from "../../use-api";

/**
 * Mode édition du plan 3D (lot 10) : le catalogue des parties à poser, les
 * propriétés de la partie choisie (dimensions, toit, matière, arcades, zone de
 * Home Assistant, espace relié), ses niveaux, le tracé des lignes, le relief à
 * modeler et les réglages du terrain. Chaque enregistrement passe par une
 * route de /api/homestead/plan ; la scène se redessine au retour.
 */
type Run = (work: () => Promise<unknown>, success?: string) => Promise<boolean>;
export type EditTool =
  | { tool: "select" }
  | { tool: "move" }
  | { tool: "place"; kind: PartKind }
  | { tool: "line"; kind: LineKind }
  | { tool: "relief"; mode: BrushMode; radius: number };

const num = (data: FormData, key: string) => {
  const v = String(data.get(key) ?? "")
    .replace(",", ".")
    .trim();
  return v === "" ? undefined : Number(v);
};
const text = (data: FormData, key: string) => {
  const v = String(data.get(key) ?? "").trim();
  return v === "" ? null : v;
};

export function ToolPanel({
  edit,
  setEdit,
  linePoints,
  onFinishLine,
  onCancelLine,
  reliefDirty,
  onSaveRelief,
  onResetRelief,
  busy,
  site = "homestead",
}: {
  site?: Site;
  edit: EditTool;
  setEdit: (tool: EditTool) => void;
  linePoints: number;
  onFinishLine: () => void;
  onCancelLine: () => void;
  reliefDirty: boolean;
  onSaveRelief: () => void;
  onResetRelief: () => void;
  busy: boolean;
}) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="plan-tools" role="group" aria-label="Outil">
        <button type="button" className="tool" aria-pressed={edit.tool === "select"} onClick={() => setEdit({ tool: "select" })}>
          Choisir
        </button>
        <button type="button" className="tool" aria-pressed={edit.tool === "move"} onClick={() => setEdit({ tool: "move" })}>
          Déplacer
        </button>
        {/* « Chez moi » (lot 12) n'a ni réseaux ni relief. */}
        {site === "homestead" && (
          <>
            <button
              type="button"
              className="tool"
              aria-pressed={edit.tool === "line"}
              onClick={() => setEdit({ tool: "line", kind: "rigole" })}
            >
              Tracer
            </button>
            <button
              type="button"
              className="tool"
              aria-pressed={edit.tool === "relief"}
              onClick={() => setEdit({ tool: "relief", mode: "raise", radius: 6 })}
            >
              Relief
            </button>
          </>
        )}
      </div>
      {edit.tool === "move" && <p className="tiny muted">Choisis une partie, puis fais-la glisser sur le terrain (pas de 50 cm).</p>}
      {edit.tool === "place" && (
        <p className="tiny">
          Clique sur le terrain pour poser : <b>{PART_KINDS[edit.kind].label}</b>.{" "}
          <button type="button" className="btn small" onClick={() => setEdit({ tool: "select" })}>
            Annuler
          </button>
        </p>
      )}
      {edit.tool === "line" && (
        <div className="stack" style={{ gap: 6 }}>
          <label className="field">
            <span>Sorte de ligne</span>
            <select className="select" value={edit.kind} onChange={(e) => setEdit({ tool: "line", kind: e.target.value as LineKind })}>
              {NETWORK_IDS.map((n) => (
                <optgroup key={n} label={NETWORKS[n].label}>
                  {lineKindsOf(n).map((k) => (
                    <option key={k} value={k}>
                      {LINE_KINDS[k].label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <p className="tiny muted">
            Clique point par point sur le terrain ; double-clic ou « Terminer » pour finir. Une rigole coule de son premier point vers le
            dernier.
          </p>
          <div className="cluster" style={{ gap: 6 }}>
            <button type="button" className="btn small primary" disabled={busy || linePoints < 2} onClick={onFinishLine}>
              Terminer ({linePoints} point{linePoints > 1 ? "s" : ""})
            </button>
            <button type="button" className="btn small" disabled={linePoints === 0} onClick={onCancelLine}>
              Effacer le tracé
            </button>
          </div>
        </div>
      )}
      {edit.tool === "relief" && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="plan-tools" role="group" aria-label="Pinceau">
            {(
              [
                ["raise", "Monter"],
                ["lower", "Creuser"],
                ["flatten", "Aplanir"],
                ["smooth", "Adoucir"],
              ] as const
            ).map(([mode, text]) => (
              <button
                key={mode}
                type="button"
                className="tool"
                aria-pressed={edit.mode === mode}
                onClick={() => setEdit({ ...edit, mode })}
              >
                {text}
              </button>
            ))}
          </div>
          <label className="field">
            <span>Taille du pinceau : {edit.radius} m</span>
            <input
              type="range"
              min={2}
              max={20}
              value={edit.radius}
              onChange={(e) => setEdit({ ...edit, radius: Number(e.target.value) })}
            />
          </label>
          <p className="tiny muted">Glisse sur le terrain. Rien n&apos;est enregistré avant « Enregistrer le relief ».</p>
          <div className="cluster" style={{ gap: 6 }}>
            <button type="button" className="btn small primary" disabled={busy || !reliefDirty} onClick={onSaveRelief}>
              Enregistrer le relief
            </button>
            <button type="button" className="btn small" disabled={!reliefDirty} onClick={onResetRelief}>
              Annuler les changements
            </button>
          </div>
        </div>
      )}
      <details open={edit.tool === "select" || edit.tool === "place"}>
        <summary>Ajouter une partie</summary>
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          {catalog(site)
            .filter((group) => group.kinds.length)
            .map((group) => (
              <div key={group.group}>
                <p className="tiny muted">{group.label}</p>
                <div className="plan-catalog">
                  {group.kinds.map((k) => (
                    <button
                      key={k.kind}
                      type="button"
                      className="chip"
                      aria-pressed={edit.tool === "place" && edit.kind === k.kind}
                      onClick={() => setEdit({ tool: "place", kind: k.kind })}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
        </div>
      </details>
    </div>
  );
}

/** Propriétés de la partie choisie. La clé `key={part.id}` du parent remet le formulaire à zéro d'une partie à l'autre. */
export function PartEditor({
  part,
  view,
  run,
  busy,
  onDeleted,
  layout,
  objects = [],
}: {
  part: PlanPart;
  view: PlanView;
  run: Run;
  busy: boolean;
  onDeleted: () => void;
  /** Découpe actuelle d'un meuble (lot 12). */
  layout?: { columns: number; rows: number } | null;
  /** Objets de l'inventaire qu'un meuble peut être (lot 12B). */
  objects?: { id: string; name: string }[];
}) {
  const isBuilding = part.kind === "building";
  const isFurniture = part.kind === "furniture";
  const surface = isFurniture && FURNITURE_STYLES[part.furnitureStyle ?? "bookcase"].surface;
  const home = view.site === "home";
  const linkable = view.freeSpaces;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <form
        className="stack"
        style={{ gap: 6 }}
        onSubmit={submitHandler(async (data) => {
          const patch: Record<string, unknown> = {
            name: text(data, "name") ?? part.name,
            x: num(data, "x"),
            y: num(data, "y"),
            w: num(data, "w"),
            d: num(data, "d"),
            rotation: num(data, "rotation"),
            roof: data.get("roof"),
            material: data.get("material"),
            arches: num(data, "arches"),
            haArea: text(data, "haArea"),
            notes: text(data, "notes"),
          };
          if (!isBuilding) patch.h = num(data, "h");
          const space = String(data.get("spaceId") ?? "keep");
          if (space !== "keep") patch.spaceId = space === "" ? null : space;
          if (isFurniture) {
            // Ni toit, ni matière, ni arcades pour un meuble : leurs champs ne sont pas affichés.
            delete patch.roof;
            delete patch.material;
            delete patch.arches;
            const style = String(data.get("furnitureStyle") ?? "");
            if (style && style !== part.furnitureStyle) patch.furnitureStyle = style;
            const objectId = String(data.get("objectId") ?? "");
            if (objectId !== (part.objectId ?? "")) patch.objectId = objectId || null;
          }
          for (const k of Object.keys(patch)) if (patch[k] === undefined) delete patch[k];
          await run(() => api(`/api/homestead/plan/parties/${part.id}`, { method: "PATCH", body: patch }), "Enregistré.");
        })}
      >
        <label className="field">
          <span>Nom</span>
          <input className="input" name="name" defaultValue={part.name} required maxLength={120} />
        </label>
        <div className="plan-dims">
          {(
            [
              ["x", "Ouest → est (m)", part.x],
              ["y", "Nord → sud (m)", part.y],
              ["w", "Largeur (m)", part.w],
              ["d", "Profondeur (m)", part.d],
            ] as const
          ).map(([name, text, value]) => (
            <label key={name} className="field">
              <span>{text}</span>
              <input className="input" name={name} inputMode="decimal" defaultValue={String(value)} required />
            </label>
          ))}
          {!isBuilding && (
            <label className="field">
              <span>Hauteur (m)</span>
              <input className="input" name="h" inputMode="decimal" defaultValue={String(part.h)} required />
            </label>
          )}
          <label className="field">
            <span>Rotation (°)</span>
            <input className="input" name="rotation" inputMode="numeric" defaultValue={String(part.rotation)} required />
          </label>
        </div>
        {isFurniture && (
          <div className="form-grid">
            <label className="field">
              <span>Forme</span>
              <select className="select" name="furnitureStyle" defaultValue={part.furnitureStyle ?? "bookcase"}>
                {FURNITURE_STYLE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {FURNITURE_STYLES[id].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>C&apos;est un objet de l&apos;inventaire</span>
              <select className="select" name="objectId" defaultValue={part.objectId ?? ""}>
                <option value="">Non</option>
                {part.objectId && !objects.some((o) => o.id === part.objectId) && (
                  <option value={part.objectId}>{part.objectName ?? "Objet relié"}</option>
                )}
                {objects.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {isFurniture && part.objectId && (
          <p className="tiny inline-links">
            Ce meuble est <Link href={`/inventaire/objets/${part.objectId}`}>{part.objectName ?? "un objet de l'inventaire"}</Link> (valeur,
            photo, facture).
          </p>
        )}
        {!isFurniture && (
          <div className="form-grid">
            <label className="field">
              <span>Toit</span>
              <select className="select" name="roof" defaultValue={part.roof}>
                {Object.entries(ROOFS).map(([id, t]) => (
                  <option key={id} value={id}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Matière</span>
              <select className="select" name="material" defaultValue={part.material}>
                {Object.entries(MATERIALS).map(([id, t]) => (
                  <option key={id} value={id}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Arcades</span>
              <input className="input" name="arches" inputMode="numeric" defaultValue={String(part.arches)} />
            </label>
          </div>
        )}
        <label className="field">
          <span>Zone de Home Assistant</span>
          <input className="input" name="haArea" list="plan-areas" defaultValue={part.haArea ?? ""} maxLength={100} />
          <datalist id="plan-areas">
            {view.areas.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </label>
        {!home && !isFurniture && (
          <label className="field">
            <span>Espace du Homestead</span>
            <select className="select" name="spaceId" defaultValue="keep">
              <option value="keep">{part.spaceId ? "Garder l'espace relié" : "Aucun (garder)"}</option>
              {part.spaceId && <option value="">Délier l&apos;espace</option>}
              {linkable.map((s) => (
                <option key={s.id} value={s.id}>
                  Relier à « {s.name} »
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Notes</span>
          <textarea className="textarea" name="notes" defaultValue={part.notes ?? ""} maxLength={2000} />
        </label>
        <div className="cluster" style={{ gap: 6 }}>
          <button type="submit" className="btn small primary" disabled={busy}>
            Enregistrer
          </button>
          <button
            type="button"
            className="btn small danger"
            disabled={busy}
            onClick={async () => {
              if (
                await run(
                  () => api(`/api/homestead/plan/parties/${part.id}`, { method: "DELETE" }),
                  "Partie retirée du plan (son espace est gardé).",
                )
              ) {
                onDeleted();
              }
            }}
          >
            Retirer du plan
          </button>
        </div>
      </form>
      {isBuilding && <Levels part={part} view={view} run={run} busy={busy} />}
      {isFurniture && <FurnitureLayout part={part} layout={layout ?? null} surface={surface} run={run} busy={busy} />}
      {FURNITURE_HOSTS.includes(part.kind) && <AddFurniture part={part} view={view} run={run} busy={busy} />}
    </div>
  );
}

/** Lot 12 : un meuble se pose dans une pièce, contre son mur nord, à 20 cm du coin. */
function AddFurniture({ part, view, run, busy }: { part: PlanPart; view: PlanView; run: Run; busy: boolean }) {
  const count = view.parts.filter((p) => p.parentId === part.id && p.kind === "furniture").length;
  return (
    <form
      className="cluster"
      style={{ gap: 6, alignItems: "flex-end" }}
      onSubmit={submitHandler(async (data) => {
        const styleId = String(data.get("furnitureStyle") ?? "bookcase") as keyof typeof FURNITURE_STYLES;
        const style = FURNITURE_STYLES[styleId] ?? FURNITURE_STYLES.bookcase;
        await run(
          () =>
            api("/api/homestead/plan/parties", {
              body: {
                site: view.site,
                kind: "furniture",
                furnitureStyle: styleId,
                name: `Meuble ${count + 1}`,
                parentId: part.id,
                ...placeInParent(part, {
                  x: part.x + 0.2 + count * 1.0,
                  y: part.y + 0.2,
                  w: Math.min(style.w, Math.max(0.3, part.w - 0.4)),
                  d: Math.min(style.d, Math.max(0.2, part.d - 0.4)),
                }),
                h: style.h,
              },
            }),
          style.surface ? "Meuble ajouté (on pose les objets sur son dessus)." : "Meuble ajouté (découpé en étagères d'après sa taille).",
        );
      })}
    >
      <label className="field">
        <span>Forme du meuble</span>
        <select className="select" name="furnitureStyle" defaultValue="bookcase">
          {FURNITURE_STYLE_IDS.map((id) => (
            <option key={id} value={id}>
              {FURNITURE_STYLES[id].label}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Ajouter un meuble
      </button>
    </form>
  );
}

/** Lot 12 : la découpe d'un meuble en colonnes et étagères, et le lien vers sa vue de près. */
function FurnitureLayout({
  part,
  layout,
  surface,
  run,
  busy,
}: {
  part: PlanPart;
  layout: { columns: number; rows: number } | null;
  surface: boolean;
  run: Run;
  busy: boolean;
}) {
  if (surface)
    return (
      <section className="stack" style={{ gap: 6 }} aria-label="Dessus">
        <h3 className="plan-side-sub">Dessus</h3>
        <p className="tiny muted">Ce meuble n&apos;a que son dessus : on y pose des objets (une lampe, une pendule).</p>
        <Link className="btn small" href={`/inventaire/bibliotheque/meuble/${part.id}`}>
          Ouvrir le meuble
        </Link>
      </section>
    );
  return (
    <section className="stack" style={{ gap: 6 }} aria-label="Étagères">
      <h3 className="plan-side-sub">Étagères</h3>
      <form
        className="cluster"
        style={{ gap: 6, alignItems: "flex-end" }}
        onSubmit={submitHandler(async (data) => {
          await run(
            () =>
              api(`/api/homestead/plan/parties/${part.id}/etageres`, {
                method: "PUT",
                body: { columns: num(data, "columns"), rows: num(data, "rows") },
              }),
            "Découpe enregistrée. Les livres des cases retirées sont de nouveau « à ranger ».",
          );
        })}
      >
        <label className="field">
          <span>Colonnes</span>
          <input
            className="input"
            name="columns"
            inputMode="numeric"
            defaultValue={String(layout?.columns ?? 1)}
            required
            style={{ width: 80 }}
          />
        </label>
        <label className="field">
          <span>Étagères par colonne</span>
          <input
            className="input"
            name="rows"
            inputMode="numeric"
            defaultValue={String(layout?.rows ?? 6)}
            required
            style={{ width: 80 }}
          />
        </label>
        <button type="submit" className="btn small" disabled={busy}>
          Redécouper
        </button>
      </form>
      <p className="tiny muted">Les cases qui restent gardent leurs livres.</p>
      <Link className="btn small" href={`/inventaire/bibliotheque/meuble/${part.id}`}>
        Ouvrir le meuble
      </Link>
    </section>
  );
}

function Levels({ part, view, run, busy }: { part: PlanPart; view: PlanView; run: Run; busy: boolean }) {
  const levels = [...part.levels].sort((a, b) => b.level - a.level);
  const roomsOn = (level: number) => view.parts.filter((p) => p.parentId === part.id && p.level === level).length;
  const extremes = new Set([levels[0]?.level, levels[levels.length - 1]?.level]);
  return (
    <section className="stack" style={{ gap: 6 }} aria-label="Niveaux">
      <h3 className="plan-side-sub">Niveaux</h3>
      <div className="cluster" style={{ gap: 6 }}>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => run(() => api(`/api/homestead/plan/parties/${part.id}/niveaux`, { body: { direction: "up" } }), "Étage ajouté.")}
        >
          Ajouter un étage
        </button>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            run(() => api(`/api/homestead/plan/parties/${part.id}/niveaux`, { body: { direction: "down" } }), "Sous-sol ajouté.")
          }
        >
          Ajouter un sous-sol
        </button>
      </div>
      <ul className="list" style={{ gap: 8 }}>
        {levels.map((l) => (
          <li key={l.level}>
            <form
              className="plan-level"
              onSubmit={submitHandler(async (data) => {
                await run(
                  () =>
                    api(`/api/homestead/plan/parties/${part.id}/niveaux/${l.level}`, {
                      method: "PATCH",
                      body: { name: text(data, "name") ?? l.name, heightM: num(data, "heightM") ?? l.heightM },
                    }),
                  "Niveau enregistré.",
                );
              })}
            >
              <label className="field">
                <span className="sr">Nom du niveau {levelName(l.level)}</span>
                <input className="input" name="name" defaultValue={l.name} maxLength={60} />
              </label>
              <label className="field">
                <span className="sr">Hauteur sous plafond de {l.name} (m)</span>
                <input className="input" name="heightM" inputMode="decimal" defaultValue={String(l.heightM)} />
              </label>
              <button type="submit" className="btn small" disabled={busy}>
                OK<span className="sr"> : enregistrer {l.name}</span>
              </button>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                aria-label={`Ajouter une pièce : ${l.name}`}
                onClick={() =>
                  run(
                    () =>
                      api("/api/homestead/plan/parties", {
                        body: {
                          site: view.site,
                          kind: "room",
                          name: `Pièce ${roomsOn(l.level) + 1}`,
                          parentId: part.id,
                          level: l.level,
                          // Dans le repère du bâtiment : une pièce d'un bâtiment tourné est tournée avec lui.
                          ...placeInParent(part, {
                            x: part.x + 0.5,
                            y: part.y + 0.5,
                            w: Math.min(PART_KINDS.room.w, part.w - 1),
                            d: Math.min(PART_KINDS.room.d, part.d - 1),
                          }),
                        },
                      }),
                    "Pièce ajoutée.",
                  )
                }
              >
                + pièce
              </button>
              {l.level !== 0 && extremes.has(l.level) && (
                <button
                  type="button"
                  className="plan-x"
                  disabled={busy}
                  aria-label={`Enlever ${l.name}`}
                  onClick={() => run(() => api(`/api/homestead/plan/parties/${part.id}/niveaux/${l.level}`, { method: "DELETE" }))}
                >
                  ×
                </button>
              )}
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}

const outlineText = (outline: [number, number][] | null) => (outline ? outline.map(([x, y]) => `${x} ${y}`).join("; ") : "");

/** « Chez moi » (lot 12) : un rectangle, sans contours, relief ni position. */
function HomeTerrainEditor({ view, run, busy }: { view: PlanView; run: Run; busy: boolean }) {
  return (
    <form
      className="stack"
      style={{ gap: 6 }}
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api("/api/maison/plan", { method: "PUT", body: { width: num(data, "width"), depth: num(data, "depth") } }),
          "Taille enregistrée.",
        );
      })}
    >
      <div className="plan-dims">
        <label className="field">
          <span>Largeur (m)</span>
          <input className="input" name="width" inputMode="decimal" defaultValue={String(view.terrain.width)} required />
        </label>
        <label className="field">
          <span>Profondeur (m)</span>
          <input className="input" name="depth" inputMode="decimal" defaultValue={String(view.terrain.depth)} required />
        </label>
      </div>
      <button type="submit" className="btn small" disabled={busy}>
        Enregistrer la taille
      </button>
    </form>
  );
}

export function TerrainEditor({ view, run, busy }: { view: PlanView; run: Run; busy: boolean }) {
  if (view.site === "home") return <HomeTerrainEditor view={view} run={run} busy={busy} />;
  const t = view.terrain;
  return (
    <form
      className="stack"
      style={{ gap: 6 }}
      onSubmit={submitHandler(async (data) => {
        const raw = String(data.get("outline") ?? "").trim();
        const outline = raw
          ? raw
              .split(";")
              .map(
                (pair) =>
                  pair
                    .trim()
                    .split(/[\s,]+/)
                    .map(Number) as [number, number],
              )
              .filter((p) => p.length === 2 && p.every(Number.isFinite))
          : null;
        const lat = num(data, "latitude");
        const lon = num(data, "longitude");
        const located = lat !== undefined && lon !== undefined;
        await run(
          () =>
            api("/api/homestead/plan", {
              method: "PATCH",
              body: {
                width: num(data, "width"),
                depth: num(data, "depth"),
                outline: outline && outline.length >= 3 ? outline : null,
                northDeg: num(data, "northDeg") ?? 0,
                latitude: located ? lat : null,
                longitude: located ? lon : null,
                listingId: text(data, "listingId"),
                heatNeedKwh: num(data, "heatNeedKwh") ?? null,
              },
            }),
          "Terrain enregistré.",
        );
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Largeur (m)</span>
          <input className="input" name="width" inputMode="decimal" defaultValue={String(t.width)} required />
        </label>
        <label className="field">
          <span>Profondeur (m)</span>
          <input className="input" name="depth" inputMode="decimal" defaultValue={String(t.depth)} required />
        </label>
        <label className="field">
          <span>Nord (° depuis le haut)</span>
          <input className="input" name="northDeg" inputMode="numeric" defaultValue={String(t.northDeg)} />
        </label>
      </div>
      <label className="field">
        <span>Contours réels (facultatif)</span>
        <textarea className="textarea" name="outline" defaultValue={outlineText(t.outline)} placeholder="0 0; 60 0; 64 40; 0 44" />
      </label>
      <p className="tiny muted">Points « x y » en mètres séparés par des points-virgules, depuis le coin nord-ouest.</p>
      <div className="form-grid">
        <label className="field">
          <span>Latitude</span>
          <input className="input" name="latitude" inputMode="decimal" defaultValue={t.latitude ?? ""} />
        </label>
        <label className="field">
          <span>Longitude</span>
          <input className="input" name="longitude" inputMode="decimal" defaultValue={t.longitude ?? ""} />
        </label>
      </div>
      <label className="field">
        <span>Annonce de terrain</span>
        <select className="select" name="listingId" defaultValue={t.listingId ?? ""}>
          <option value="">Aucune</option>
          {view.listings.map((l) => (
            <option key={l.id} value={l.id}>
              {l.title}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Besoin de chaleur (kWh par an, vide = estimé)</span>
        <input className="input" name="heatNeedKwh" inputMode="numeric" defaultValue={t.heatNeedKwh ?? ""} />
      </label>
      <button type="submit" className="btn small primary" disabled={busy}>
        Enregistrer le terrain
      </button>
    </form>
  );
}

export function ArchivedParts({ view, run, busy }: { view: PlanView; run: Run; busy: boolean }) {
  if (!view.archived.length) return <p className="tiny muted">Aucune partie retirée.</p>;
  return (
    <ul className="list" style={{ gap: 4 }}>
      {view.archived.map((p) => (
        <li key={p.id} className="row">
          <span>{p.name}</span>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            aria-label={`Remettre ${p.name} sur le plan`}
            onClick={() => run(() => api(`/api/homestead/plan/parties/${p.id}/restaurer`, { body: {} }), "Partie remise sur le plan.")}
          >
            Remettre
          </button>
        </li>
      ))}
    </ul>
  );
}
