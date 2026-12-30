"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { label, SPACE_STATUSES } from "@/domains/homestead/format";
import { partDisplay, type Moment } from "@/domains/homestead/plan-calc";
import {
  defaultPanePosition,
  levelName,
  NETWORKS,
  NETWORK_IDS,
  NETWORK_SLUGS,
  PANES,
  PART_KINDS,
  paneHeight,
  panesFor,
  type Network,
  type Pane,
} from "@/domains/homestead/plan-format";
import { brush, flatRelief, type Point, type Relief } from "@/domains/homestead/plan-geometry";
import type { PlanPart } from "@/domains/homestead/plan";
import type { PlanView } from "@/domains/homestead/plan-view";
import type { FurnitureFronts } from "@/domains/inventory/library";
import { DEFAULT_LOCATION, SEASON_DAYS, solarPosition, sunDirection, sunInstant } from "@/domains/homestead/sun";
import { Feedback, useAction } from "../../use-action";
import { api } from "../../use-api";
import { ArchivedParts, PartEditor, TerrainEditor, ToolPanel, type EditTool } from "./edit-panel";
import { NetworkPanel } from "./network-panel";
import { FloatingPane, PaneContent, type PaneState } from "./panes";
import type { PlanScene, SceneInput } from "./scene";

/**
 * Atelier du plan 3D du Homestead (lot 10, ADR 0037). Tout l'état de l'écran
 * vit ici : la vue (plan ou réseau), le moment du projet, la coupe « sans
 * toits », le niveau regardé, la partie choisie, ses fenêtres, le soleil et le
 * mode édition. La scène Three.js (./scene.ts) ne fait que dessiner et
 * remonter les clics ; elle est chargée à part, pour que le reste de SYLAS
 * n'embarque pas Three.js.
 */
type Mode = "plan" | Network;
type Positions = Record<string, Partial<Record<Pane, PaneState>>>;

/** Le choix « rendu soigné / simple » se garde sur l'appareil : c'est lui qui peine ou non. */
const QUALITY_KEY = "sylas:plan-rendu";
const qualityWatchers = new Set<() => void>();
const watchQuality = (notify: () => void) => {
  qualityWatchers.add(notify);
  return () => void qualityWatchers.delete(notify);
};
/** Mémoire de la visite, si le stockage est refusé (navigation privée). */
let fineThisVisit: boolean | null = null;
function readFine(): boolean {
  if (fineThisVisit !== null) return fineThisVisit;
  try {
    return window.localStorage.getItem(QUALITY_KEY) !== "simple";
  } catch {
    return true;
  }
}
function chooseFine(next: boolean): void {
  fineThisVisit = next;
  try {
    window.localStorage.setItem(QUALITY_KEY, next ? "soigne" : "simple");
  } catch {
    // Le choix vaudra pour cette visite seulement.
  }
  qualityWatchers.forEach((notify) => notify());
}

export function PlanStudio({
  view,
  today,
  fronts = {},
  objects = [],
  initialMode = "plan",
}: {
  view: PlanView;
  /** La vue demandée par l'adresse (`?vue=eau`) : le plan ou un réseau. */
  initialMode?: Mode;
  today: string;
  /** Le devant des meubles (lot 12) : pour chaque meuble, ses étagères et ce qui y est rangé, de gauche à droite. */
  fronts?: FurnitureFronts;
  /** Objets de l'inventaire qu'un meuble peut être (lot 12B). */
  objects?: { id: string; name: string }[];
}) {
  const home = view.site === "home";
  const { busy, error, notice, run, setError } = useAction();
  const [mode, setModeState] = useState<Mode>(initialMode);
  // Une autre vue choisie dans le menu (même page, autre adresse) : on la suit.
  const [askedMode, setAskedMode] = useState(initialMode);
  if (askedMode !== initialMode) {
    setAskedMode(initialMode);
    setModeState(initialMode);
  }
  // L'adresse suit la vue : un rechargement ou un lien partagé rouvre la même.
  const setMode = (next: Mode) => {
    setModeState(next);
    const url = new URL(window.location.href);
    if (next === "plan") url.searchParams.delete("vue");
    else url.searchParams.set("vue", NETWORK_SLUGS[next]);
    window.history.replaceState(null, "", url);
  };
  const [moment, setMoment] = useState<Moment>("all");
  const [cutaway, setCutaway] = useState(false);
  // Rendu soigné (ciel, matières, ombres de contact) par défaut ; « simple » se retient sur cet appareil.
  const fine = useSyncExternalStore(watchQuality, readFine, () => true);
  const [focusLevel, setFocusLevel] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState<EditTool>({ tool: "select" });
  const [linePoints, setLinePoints] = useState<Point[]>([]);
  const [reliefDraft, setReliefDraft] = useState<Relief | null>(null);
  const [season, setSeason] = useState(2);
  const [hour, setHour] = useState(15);
  const [webgl, setWebgl] = useState<"loading" | "ok" | "none">("loading");
  const [stage, setStage] = useState({ width: 1100, height: 720 });
  const [positions, setPositions] = useState<Positions>(() =>
    Object.fromEntries(
      Object.entries(view.panes).map(([id, list]) => [
        id,
        Object.fromEntries(list.map((p) => [p.pane, { x: p.x, y: p.y, hidden: p.hidden }])),
      ]),
    ),
  );
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PlanScene | null>(null);
  const brushRef = useRef<Relief | null>(null);

  const parts = view.parts;
  const selected = parts.find((p) => p.id === selectedId) ?? null;
  const building = selected ? (selected.kind === "building" ? selected : (parts.find((p) => p.id === selected.parentId) ?? null)) : null;
  const display = useMemo(() => partDisplay(parts, moment), [parts, moment]);
  const phases = useMemo(
    () => [...new Set(parts.map((p) => p.space?.phase).filter((n): n is number => n !== undefined))].sort((a, b) => a - b),
    [parts],
  );

  const location =
    view.terrain.latitude !== null && view.terrain.longitude !== null
      ? { latitude: view.terrain.latitude, longitude: view.terrain.longitude }
      : null;
  const sun = useMemo(() => {
    const where = location ?? DEFAULT_LOCATION;
    const day = `${today.slice(0, 4)}-${SEASON_DAYS[season]!.monthDay}`;
    const position = solarPosition(sunInstant(day, hour), where.latitude, where.longitude);
    return { position, direction: sunDirection(position, view.terrain.northDeg) };
  }, [location?.latitude, location?.longitude, season, hour, today, view.terrain.northDeg]); // eslint-disable-line react-hooks/exhaustive-deps

  // La scène appelle toujours la dernière version des gestionnaires (pas de scène recréée à chaque rendu).
  const handlers = useRef({
    onSelect: (_id: string | null) => {},
    onGroundClick: (_p: Point) => {},
    onFinishLine: () => {},
    onBrush: (_p: Point) => {},
    onBrushEnd: () => {},
    onMove: (_id: string, _x: number, _y: number) => {},
  });

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    setFocusLevel(null);
  }, []);

  const finishLine = async () => {
    if (edit.tool !== "line" || linePoints.length < 2) return;
    const points = linePoints;
    if (await run(() => api("/api/homestead/plan/lignes", { body: { kind: edit.kind, points } }), "Ligne tracée.")) setLinePoints([]);
  };

  // Une partie posée près d'un bord est ramenée dans le terrain ; chez moi (lot 12), un logement par défaut tient dans l'emprise.
  const placeBox = (kind: keyof typeof PART_KINDS, point: Point) => {
    const k = PART_KINDS[kind];
    const w = Math.min(k.w, view.terrain.width - 1);
    const d = Math.min(k.d, view.terrain.depth - 1);
    const x = Math.max(0, Math.min(point[0], view.terrain.width - w));
    const y = Math.max(0, Math.min(point[1], view.terrain.depth - d));
    return home ? { x, y, w, d } : { x, y };
  };

  const latest: typeof handlers.current = {
    onSelect: (id) => {
      if (edit.tool === "move" && !id) return;
      select(id);
    },
    onGroundClick: async (point) => {
      if (edit.tool === "line") {
        setLinePoints((list) => [...list, point]);
        return;
      }
      if (edit.tool !== "place") return;
      const kind = edit.kind;
      const count = parts.filter((p) => p.kind === kind).length;
      let id: string | null = null;
      const ok = await run(async () => {
        id = (
          await api<{ id: string }>("/api/homestead/plan/parties", {
            body: { site: view.site, kind, name: `${PART_KINDS[kind].label} ${count + 1}`, ...placeBox(kind, point) },
          })
        ).id;
      }, "Partie posée.");
      if (ok) {
        setEdit({ tool: "select" });
        select(id);
      }
    },
    onFinishLine: () => void finishLine(),
    onBrush: (point) => {
      if (edit.tool !== "relief") return;
      const base =
        brushRef.current ?? reliefDraft ?? view.relief ?? flatRelief(view.terrain.width, view.terrain.depth, view.terrain.reliefStep);
      brushRef.current = brush(base, view.terrain.reliefStep, point, { radius: edit.radius, mode: edit.mode });
      sceneRef.current?.setRelief(brushRef.current);
    },
    onBrushEnd: () => {
      if (brushRef.current) setReliefDraft(brushRef.current);
      brushRef.current = null;
    },
    onMove: (id, x, y) => void run(() => api(`/api/homestead/plan/parties/${id}`, { method: "PATCH", body: { x, y } }), "Partie déplacée."),
  };
  useEffect(() => {
    handlers.current = latest;
  });

  // Largeur de la vue : les fenêtres par défaut se rangent contre ses bords.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setStage({ width: el.clientWidth || 1100, height: el.clientHeight || 720 }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Chargement de la scène, une seule fois.
  useEffect(() => {
    let disposed = false;
    void import("./scene").then(({ PlanScene, webglAvailable }) => {
      if (disposed || !stageRef.current) return;
      if (!webglAvailable()) {
        setWebgl("none");
        return;
      }
      sceneRef.current = new PlanScene(stageRef.current, {
        onSelect: (id) => handlers.current.onSelect(id),
        onGroundClick: (p) => handlers.current.onGroundClick(p),
        onFinishLine: () => handlers.current.onFinishLine(),
        onBrush: (p) => handlers.current.onBrush(p),
        onBrushEnd: () => handlers.current.onBrushEnd(),
        onMove: (id, x, y) => handlers.current.onMove(id, x, y),
      });
      setWebgl("ok");
    });
    return () => {
      disposed = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  const plantCounts = useMemo(
    () => Object.fromEntries(parts.map((p) => [p.id, p.spaceId ? (view.plants[p.spaceId]?.length ?? 0) : 0])),
    [parts, view.plants],
  );

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || webgl !== "ok") return;
    const input: SceneInput = {
      terrain: view.terrain,
      relief: reliefDraft ?? view.relief,
      parts,
      lines: view.lines,
      flows: view.flows,
      plantCounts,
      fronts,
      display,
      view: mode,
      selectedId,
      cutaway,
      focus: building && focusLevel !== null ? { buildingId: building.id, level: focusLevel } : null,
      sun: { ...sun.direction, elevation: sun.position.elevation },
    };
    scene.setQuality(fine ? "soigne" : "simple");
    scene.update(input);
  }, [fine, webgl, view, parts, reliefDraft, plantCounts, fronts, display, mode, selectedId, cutaway, building, focusLevel, sun]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || webgl !== "ok") return;
    const tool = editing ? edit.tool : "select";
    const k = edit.tool === "place" ? PART_KINDS[edit.kind] : null;
    scene.setTool(tool, k ? { w: k.w, d: k.d, h: k.h, rotation: 0 } : null);
  }, [webgl, editing, edit]);

  useEffect(() => {
    sceneRef.current?.setDrawing(edit.tool === "line" && editing ? linePoints : null);
  }, [linePoints, edit, editing, webgl]);

  // ── Fenêtres ────────────────────────────────────────────────────────
  const panes: Pane[] = selected ? panesFor(selected.kind, Boolean(selected.spaceId), view.site) : [];
  const paneState = (pane: Pane, index: number): PaneState => {
    const saved = selected ? positions[selected.id]?.[pane] : undefined;
    if (saved) return saved;
    return { ...defaultPanePosition(index, stage.width, stage.height, panes.length), hidden: false };
  };
  // Les enregistrements partent un par un, et seul le dernier en attente
  // compte : deux envois simultanés pouvaient arriver dans le désordre, et la
  // base gardait alors l'avant-dernière place (deux flèches de suite au clavier).
  const paneSaves = useRef<{ busy: boolean; queue: Map<string, { method: "PUT" | "DELETE"; body?: unknown }> }>({
    busy: false,
    queue: new Map(),
  });
  const queuePaneSave = (partId: string, request: { method: "PUT" | "DELETE"; body?: unknown }) => {
    const saves = paneSaves.current;
    saves.queue.delete(partId);
    saves.queue.set(partId, request);
    if (saves.busy) return;
    saves.busy = true;
    void (async () => {
      for (let entry = saves.queue.entries().next(); !entry.done; entry = saves.queue.entries().next()) {
        const [id, req] = entry.value;
        saves.queue.delete(id);
        await api(`/api/homestead/plan/parties/${id}/fenetres`, req).catch(() =>
          setError(
            req.method === "DELETE" ? "Les fenêtres n'ont pas pu être remises en place." : "La place des fenêtres n'a pas pu être retenue.",
          ),
        );
      }
      saves.busy = false;
    })();
  };
  const savePanes = (partId: string, next: Partial<Record<Pane, PaneState>>) => {
    const list = panes.map((pane, i) => ({ pane, ...(next[pane] ?? paneState(pane, i)) }));
    queuePaneSave(partId, { method: "PUT", body: list });
  };
  const setPane = (pane: Pane, index: number, change: Partial<PaneState>, persist: boolean) => {
    if (!selected) return;
    const current = { ...Object.fromEntries(panes.map((p, i) => [p, paneState(p, i)])), ...positions[selected.id] } as Record<
      Pane,
      PaneState
    >;
    const next = { ...current, [pane]: { ...paneState(pane, index), ...change } };
    setPositions((all) => ({ ...all, [selected.id]: next }));
    if (persist) savePanes(selected.id, next);
  };
  const hiddenPanes = panes.filter((p, i) => paneState(p, i).hidden);
  const resetPanes = () => {
    if (!selected) return;
    const id = selected.id;
    setPositions((all) => {
      const copy = { ...all };
      delete copy[id];
      return copy;
    });
    queuePaneSave(id, { method: "DELETE" });
  };

  const saveRelief = async () => {
    if (!reliefDraft) return;
    if (await run(() => api("/api/homestead/plan/relief", { method: "PUT", body: { relief: reliefDraft } }), "Relief enregistré."))
      setReliefDraft(null);
  };

  const momentValue = typeof moment === "number" ? `phase-${moment}` : moment;

  return (
    <div className="plan-studio">
      <div className="plan-toolbar">
        {!home && (
          <div className="plan-tools" role="group" aria-label="Vue">
            <button type="button" className="tool" aria-pressed={mode === "plan"} onClick={() => setMode("plan")}>
              Plan
            </button>
            {NETWORK_IDS.map((n) => (
              <button key={n} type="button" className="tool" aria-pressed={mode === n} onClick={() => setMode(n)}>
                {NETWORKS[n].label}
              </button>
            ))}
          </div>
        )}
        {!home && (
          <label className="plan-inline">
            <span>Moment</span>
            <select
              className="select"
              value={momentValue}
              onChange={(e) => {
                const v = e.target.value;
                setMoment(v === "today" || v === "all" ? v : Number(v.slice(6)));
              }}
            >
              <option value="all">Tout le projet</option>
              <option value="today">Aujourd&apos;hui (le reste en fantôme)</option>
              {phases.map((p) => (
                <option key={p} value={`phase-${p}`}>
                  Jusqu&apos;à la phase {p}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="tool" aria-pressed={cutaway} onClick={() => setCutaway(!cutaway)}>
          Sans toits
        </button>
        <button
          type="button"
          className="tool"
          aria-pressed={fine}
          title="Ciel, matières et ombres de contact. À couper si la vue rame sur cet appareil."
          onClick={() => chooseFine(!fine)}
        >
          Rendu soigné
        </button>
        <div className="plan-tools" role="group" aria-label="Caméra">
          <button type="button" className="tool" onClick={() => sceneRef.current?.frame("3d")}>
            Vue 3D
          </button>
          <button type="button" className="tool" onClick={() => sceneRef.current?.frame("top")}>
            Du dessus
          </button>
          <button type="button" className="tool" aria-label="Rapprocher" onClick={() => sceneRef.current?.zoom(0.8)}>
            +
          </button>
          <button type="button" className="tool" aria-label="Éloigner" onClick={() => sceneRef.current?.zoom(1.25)}>
            −
          </button>
        </div>
        <button
          type="button"
          className={`btn small plan-edit-toggle${editing ? " primary" : ""}`}
          aria-pressed={editing}
          onClick={() => {
            setEditing(!editing);
            setEdit({ tool: "select" });
            setLinePoints([]);
          }}
        >
          {editing ? "Terminer l'édition" : "Modifier le plan"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />

      <div className="plan-body" data-side={mode !== "plan" || undefined} data-edit={editing || undefined}>
        {mode !== "plan" && <NetworkPanel network={mode} view={view} selectedId={selectedId} onSelect={select} run={run} busy={busy} />}

        <div className="plan-stage-wrap">
          <div className="plan-stage" ref={stageRef} data-tool={editing ? edit.tool : "select"}>
            {webgl === "none" && (
              <p className="plan-fallback">
                Ce navigateur n&apos;affiche pas la 3D (WebGL désactivé). La liste des parties, sous la vue, reste utilisable.
              </p>
            )}
            {webgl === "loading" && <p className="plan-fallback tiny muted">Chargement de la vue 3D…</p>}
          </div>

          <div className="plan-overlay">
            {!home && (
              <div className="plan-sun">
                <label className="plan-inline">
                  <span>Soleil</span>
                  <select className="select" value={season} onChange={(e) => setSeason(Number(e.target.value))}>
                    {SEASON_DAYS.map((d, i) => (
                      <option key={d.id} value={i}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="plan-inline">
                  <span className="mono">{`${Math.floor(hour)}h${hour % 1 ? "30" : "00"}`}</span>
                  <input
                    type="range"
                    min={5}
                    max={22}
                    step={0.5}
                    value={hour}
                    onChange={(e) => setHour(Number(e.target.value))}
                    aria-label="Heure du soleil"
                  />
                </label>
                <span className="tiny muted">
                  {sun.position.elevation > 0
                    ? `hauteur ${Math.round(sun.position.elevation)}°, azimut ${Math.round(sun.position.azimuth)}°`
                    : "sous l'horizon"}
                  {!location && " · position de Bruxelles"}
                </span>
              </div>
            )}
            {building && building.levels.length > 1 && (
              <div className="plan-levels" role="group" aria-label={`Niveaux de ${building.name}`}>
                <button type="button" className="tool" aria-pressed={focusLevel === null} onClick={() => setFocusLevel(null)}>
                  Tous
                </button>
                {[...building.levels]
                  .sort((a, b) => b.level - a.level)
                  .map((l) => (
                    <button
                      key={l.level}
                      type="button"
                      className="tool"
                      aria-pressed={focusLevel === l.level}
                      onClick={() => setFocusLevel(l.level)}
                    >
                      {l.name}
                    </button>
                  ))}
              </div>
            )}
          </div>

          {selected && (
            <div className="plan-panes" aria-label={`Fenêtres de ${selected.name}`} role="region">
              <div className="plan-panes-bar">
                <b>{selected.name}</b>
                {hiddenPanes.map((pane) => (
                  <button
                    key={pane}
                    type="button"
                    className="chip"
                    onClick={() => setPane(pane, panes.indexOf(pane), { hidden: false }, true)}
                  >
                    Rouvrir : {PANES[pane]}
                  </button>
                ))}
                <button type="button" className="chip" onClick={resetPanes}>
                  Remettre les fenêtres en place
                </button>
                <button type="button" className="chip" onClick={() => select(null)}>
                  Fermer tout
                </button>
              </div>
              {panes.map((pane, i) => {
                const state = paneState(pane, i);
                if (state.hidden) return null;
                return (
                  <FloatingPane
                    key={`${selected.id}-${pane}`}
                    pane={pane}
                    title={PANES[pane]}
                    state={state}
                    onMove={(x, y, done) => setPane(pane, i, { x, y }, done)}
                    onClose={() => setPane(pane, i, { hidden: true }, true)}
                    maxHeight={paneHeight(stage.height, panes.length) - 8}
                  >
                    <PaneContent pane={pane} part={selected} view={view} fronts={fronts} run={run} busy={busy} onSelect={select} />
                  </FloatingPane>
                );
              })}
            </div>
          )}
        </div>

        {editing && (
          <aside className="plan-side" aria-label="Modifier le plan">
            <h2 className="plan-side-title">Modifier</h2>
            <ToolPanel
              site={view.site}
              edit={edit}
              setEdit={(t) => {
                setEdit(t);
                if (t.tool !== "line") setLinePoints([]);
              }}
              linePoints={linePoints.length}
              onFinishLine={() => void finishLine()}
              onCancelLine={() => setLinePoints([])}
              reliefDirty={reliefDraft !== null}
              onSaveRelief={() => void saveRelief()}
              onResetRelief={() => setReliefDraft(null)}
              busy={busy}
            />
            {selected ? (
              <section className="stack" style={{ gap: 6 }} aria-label={`Propriétés de ${selected.name}`}>
                <h3 className="plan-side-sub">{selected.name}</h3>
                <PartEditor
                  key={selected.id}
                  part={selected}
                  view={view}
                  run={run}
                  busy={busy}
                  onDeleted={() => select(null)}
                  objects={objects}
                  layout={
                    fronts[selected.id]?.length
                      ? {
                          columns: Math.max(...fronts[selected.id]!.map((f) => f.col)) + 1,
                          rows: Math.max(...fronts[selected.id]!.map((f) => f.row)) + 1,
                        }
                      : null
                  }
                />
              </section>
            ) : (
              <p className="tiny muted">Choisis une partie dans la vue ou dans la liste pour la modifier.</p>
            )}
            <details>
              <summary>{home ? "Taille du logement" : "Terrain"}</summary>
              <div style={{ marginTop: 8 }}>
                <TerrainEditor view={view} run={run} busy={busy} />
              </div>
            </details>
            <details>
              <summary>Parties retirées ({view.archived.length})</summary>
              <div style={{ marginTop: 8 }}>
                <ArchivedParts view={view} run={run} busy={busy} />
              </div>
            </details>
          </aside>
        )}
      </div>

      <PartsTable
        view={view}
        display={display}
        selectedId={selectedId}
        onSelect={(id) => {
          select(id);
          sceneRef.current?.focusPart(id);
          stageRef.current?.scrollIntoView({ block: "nearest" });
        }}
      />
    </div>
  );
}

function PartsTable({
  view,
  display,
  selectedId,
  onSelect,
}: {
  view: PlanView;
  display: Record<string, string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const tops = view.parts.filter((p) => !p.parentId);
  const childrenOf = (id: string) =>
    view.parts.filter((r) => r.parentId === id).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, "fr"));
  // Bâtiment, puis ses pièces, puis les meubles de chaque pièce (lot 12).
  const rows = tops.flatMap((p) => [p, ...childrenOf(p.id).flatMap((r) => [r, ...childrenOf(r.id)])]);
  const depth = (p: PlanPart) => (!p.parentId ? 0 : view.parts.find((x) => x.id === p.parentId)?.parentId ? 2 : 1);
  return (
    <section className="panel" aria-labelledby="parties-titre">
      <h2 id="parties-titre" className="plan-side-title">
        Parties du plan <span className="mono tiny muted">{tops.length}</span>
      </h2>
      {rows.length === 0 ? (
        <p className="empty">
          {view.site === "home"
            ? "Le plan est vide. Passe en mode « Modifier le plan » pour poser ton logement, puis ses pièces et ses meubles."
            : "Le terrain est vide. Passe en mode « Modifier le plan » pour poser la maison, le cloître, le potager…"}
        </p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Partie</th>
                <th scope="col" className="plan-wide">
                  Sorte
                </th>
                <th scope="col" className="plan-wide">
                  Où
                </th>
                <th scope="col">État</th>
                <th scope="col">
                  <span className="sr">Ouvrir</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} aria-current={selectedId === p.id ? "true" : undefined}>
                  <th scope="row" style={p.parentId ? { paddingLeft: 24 * depth(p), fontWeight: 400 } : undefined}>
                    {p.name}
                  </th>
                  <td className="plan-wide">{PART_KINDS[p.kind].label}</td>
                  <td className="mono tiny plan-wide">{p.parentId ? levelName(p.level) : `${p.x} ; ${p.y} m`}</td>
                  <td className="tiny">
                    {p.space ? `${label(SPACE_STATUSES, p.space.status)} · phase ${p.space.phase}` : "—"}
                    {display[p.id] === "hidden" && " · caché à ce moment"}
                  </td>
                  <td>
                    <button type="button" className="btn small" onClick={() => onSelect(p.id)} aria-label={`Ouvrir ${p.name}`}>
                      Ouvrir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
