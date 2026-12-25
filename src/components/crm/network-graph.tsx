"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { Dimension, Importance, NetworkCircle, NetworkEdge, NetworkNode, NetworkZone } from "@/domains/crm/network";
import { boundedPlace, fanOut, ringAt, type Point } from "@/domains/crm/network-layout";
import { LEVEL_LABEL, UNKNOWN_LABEL, type Level } from "@/domains/crm/network-proximity";
import { api } from "../use-api";
import { ArrangeBar, ARROWS, DropCard, MovePad, type Tool } from "./network-arrange";
import { changeMember, NodeCircles } from "./network-circles";
import styles from "./network.module.css";

/**
 * Communication V7, étape 09B (C10) : le graphe de « Mon réseau » et de la vue Relationnelle d'une fiche.
 * Positions calculées sur le serveur (déterministes) ; ici : zoom, filtres, couleurs, liens mis en lumière, fenêtre
 * ancrée au nœud, « Pourquoi ici ? », changement de couronne avec confirmation et Annuler. Aucune animation
 * perpétuelle ; une liste textuelle équivalente suit le graphe.
 */

/** Huit teintes catégorielles validées (dataviz), dans un ordre fixe ; au-delà, gris et libellé. */
const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const OTHER = "#9c9c9c";
const FAMILY_LABEL: Record<string, string> = {
  famille: "Famille",
  personnelle: "Personnelle",
  professionnelle: "Professionnelle",
  commerciale: "Commerciale",
  associative: "Associative",
  sportive: "Sportive",
  academique: "Académique",
  reseau: "Réseau",
  administrative: "Administrative",
};
const DASH: Record<Importance, { dash: string; width: number; label: string }> = {
  majeur: { dash: "14 6", width: 2.5, label: "Majeur : tirets longs épais" },
  habituel: { dash: "5 5", width: 1.5, label: "Habituel : tirets courts" },
  peripherique: { dash: "1.5 5", width: 1.2, label: "Périphérique : points fins" },
};
const DIMENSION_LABEL: Record<Dimension, string> = {
  personnelle: "Personnelle et émotionnelle",
  professionnelle: "Professionnelle et stratégique",
  actuelle: "Dans la vie actuelle",
};
type ColorBy = "cercle" | "projet" | "relation";

type SavedView = {
  scale: number;
  focus: { x: number; y: number };
  filters: { q: string; project: string; group: string; family: string };
  colorBy: ColorBy;
  dimension: Dimension;
};
const VIEW_KEY = "sylas:reseau:vue";
/** Gardée dans l'onglet, le temps d'un aller-retour ; sans stockage (navigation privée), la carte repart à zéro. */
function keepView(view: SavedView) {
  try {
    sessionStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {}
}
function takeView(): SavedView | null {
  try {
    const raw = sessionStorage.getItem(VIEW_KEY);
    sessionStorage.removeItem(VIEW_KEY);
    return raw ? (JSON.parse(raw) as SavedView) : null;
  } catch {
    return null;
  }
}

export type GraphGroup = { key: string; label: string; importance: Partial<Record<Dimension, Importance>> };

export function NetworkGraph({
  mode,
  nodes: initialNodes,
  edges: initialEdges,
  zones,
  rings,
  groups: initialGroups,
  projects,
  circles = [],
  centerId,
  people,
}: {
  mode: "me" | "person";
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  zones: NetworkZone[];
  rings: { level: Level; radius: number; label: string }[];
  groups: GraphGroup[];
  projects: { id: string; label: string; color: string }[];
  /** Les groupes d'Alex (Mon réseau seulement). */
  circles?: NetworkCircle[];
  centerId: string;
  /** Fiches proposées pour rattacher une mention (vue d'une fiche). */
  people?: { id: string; label: string }[];
}) {
  const router = useRouter();
  const frame = useRef<HTMLDivElement>(null);
  // Ce que « Montrer ses relations » ajoute ; le reste vient du serveur (relu après chaque changement).
  const [extra, setExtra] = useState<{ nodes: NetworkNode[]; edges: NetworkEdge[]; groups: GraphGroup[] }>({
    nodes: [],
    edges: [],
    groups: [],
  });
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [scale, setScale] = useState(1);
  const [focus, setFocus] = useState({ x: 0, y: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const [activeEdge, setActiveEdge] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [colorBy, setColorBy] = useState<ColorBy>("cercle");
  const [dimension, setDimension] = useState<Dimension>("personnelle");
  const [filters, setFilters] = useState({ q: "", project: "", group: "", family: "" });
  const [notice, setNotice] = useState<{ text: string; undo?: () => Promise<void> } | null>(null);

  // 16C : les places déplacées ici, avant que le serveur ne les rende ; la bulle tenue ; le dépôt à confirmer.
  const [tool, setTool] = useState<Tool>("explorer");
  const [places, setPlaces] = useState<ReadonlyMap<string, Point>>(new Map());
  const [held, setHeld] = useState<{ id: string; at: Point; dropped: boolean } | null>(null);
  const grip = useRef<{ id: string; pointer: number; x: number; y: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const nudges = useRef<{ timer: number; id: string } | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  // V7 C11 : au retour d'« Évolution », la carte actuelle retrouve son zoom, ses filtres et ses couleurs.
  useEffect(() => {
    if (mode !== "me") return;
    const frameId = requestAnimationFrame(() => {
      const saved = takeView();
      if (!saved) return;
      setScale(saved.scale);
      setFocus(saved.focus);
      setFilters(saved.filters);
      setColorBy(saved.colorBy);
      setDimension(saved.dimension);
    });
    return () => cancelAnimationFrame(frameId);
  }, [mode]);

  const nodes = useMemo(() => {
    const known = new Set(initialNodes.map((n) => n.id));
    return [...initialNodes, ...extra.nodes.filter((n) => !known.has(n.id))].map((n) => {
      if (held?.id === n.id) return { ...n, ...held.at };
      const place = places.get(n.id);
      return place ? { ...n, ...place, moved: true } : n;
    });
  }, [initialNodes, extra.nodes, places, held]);
  const edges = useMemo(() => {
    const known = new Set(initialEdges.map((e) => e.id));
    return [...initialEdges, ...extra.edges.filter((e) => !known.has(e.id))];
  }, [initialEdges, extra.edges]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBox({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const groups = useMemo(() => {
    const known = new Set(initialGroups.map((g) => g.key));
    return [...initialGroups, ...extra.groups.filter((g) => !known.has(g.key))];
  }, [initialGroups, extra.groups]);
  const groupIndex = useMemo(() => new Map(groups.map((g, i) => [g.key, i])), [groups]);
  const projectColor = useMemo(() => new Map(projects.map((p) => [p.id, p.color])), [projects]);
  const families = useMemo(() => [...new Set(nodes.flatMap((n) => n.families))].sort(), [nodes]);
  const colorOfGroup = (key: string) => {
    const i = groupIndex.get(key);
    return i !== undefined && i < PALETTE.length ? PALETTE[i]! : OTHER;
  };
  const colorOf = (n: NetworkNode): string => {
    if (n.kind === "me") return "var(--accent)";
    if (colorBy === "projet") return n.projects[0] ? (projectColor.get(n.projects[0]) ?? OTHER) : OTHER;
    if (colorBy === "relation") {
      const i = families.indexOf(n.families[0] ?? "");
      return i >= 0 && i < PALETTE.length ? PALETTE[i]! : OTHER;
    }
    return n.groups[0] ? colorOfGroup(n.groups[0]) : OTHER;
  };
  // Un groupe retiré ou supprimé entre-temps ne laisse pas la carte grisée par un filtre qu'on ne voit plus.
  const groupFilter = groupIndex.has(filters.group) ? filters.group : "";
  const matches = (n: NetworkNode) =>
    n.kind === "me" ||
    ((!filters.q || n.label.toLowerCase().includes(filters.q.toLowerCase())) &&
      (!filters.project || n.projects.includes(filters.project)) &&
      (!groupFilter || n.groups.includes(groupFilter)) &&
      (!filters.family || n.families.includes(filters.family)));
  const filtering = Boolean(filters.q || filters.project || groupFilter || filters.family);
  const edge = edges.find((e) => e.id === activeEdge) ?? null;
  const lit = edge ? new Set([edge.a, edge.b]) : null;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const current = selected ? (byId.get(selected) ?? null) : null;

  // La fenêtre visible : 1000 × 1000 unités autour du centre, divisées par le zoom.
  const size = 1000 / scale;
  const viewBox = `${focus.x - size / 2} ${focus.y - size / 2} ${size} ${size}`;
  const toScreen = (x: number, y: number) => {
    const side = Math.min(box.width, box.height);
    const offsetX = (box.width - side) / 2;
    const offsetY = (box.height - side) / 2;
    return {
      left: offsetX + ((x - (focus.x - size / 2)) / size) * side,
      top: offsetY + ((y - (focus.y - size / 2)) / size) * side,
    };
  };

  /** Une fenêtre à côté d'un point, toujours entière dans la carte : vers le haut depuis le bas, vers la gauche depuis la droite. */
  const beside = (p: Point) => {
    const { left, top } = toScreen(p.x, p.y);
    const low = top > box.height / 2;
    const edge = Math.max(10, (low ? box.height - top : top) - 40);
    return {
      ...(low ? { bottom: edge } : { top: edge }),
      ...(left > box.width / 2 ? { right: Math.max(10, box.width - left + 16) } : { left: Math.max(10, left + 16) }),
      maxHeight: Math.max(200, box.height - edge - 10),
    };
  };

  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelected(null);
        setActiveEdge(null);
        // Échap pendant un glisser : la bulle revient d'où elle vient, rien n'est enregistré.
        grip.current = null;
        setHeld(null);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  const fail = (e: Error) => setNotice({ text: e.message });
  const applyPlaces = (list: readonly { personId: string; position: Point | null }[]) =>
    setPlaces((old) => {
      const next = new Map(old);
      for (const { personId, position } of list) {
        if (position) next.set(personId, position);
        else next.delete(personId);
      }
      return next;
    });

  const changeLevel = async (person: { id: string; label: string }, level: Level | null, position: Point | null = null) => {
    const result = await api<{ previous: Level | null; previousPosition: Point | null }>("/api/contacts/reseau/proximite", {
      body: { personId: person.id, level, position },
    });
    applyPlaces([{ personId: person.id, position }]);
    setNotice({
      text: level
        ? `${person.label} : placée dans « ${LEVEL_LABEL[level]} »${level === 5 ? ", dans la liste sous la carte" : ""}.`
        : `${person.label} : rendue à la suggestion.`,
      undo: async () => {
        await api("/api/contacts/reseau/proximite", {
          body: { personId: person.id, level: result.previous, position: result.previousPosition },
        });
        applyPlaces([{ personId: person.id, position: result.previousPosition }]);
        setNotice({ text: "Place précédente rétablie." });
        router.refresh();
      },
    });
    setSelected(null);
    router.refresh();
  };

  /** Mode Organiser : la place à l'écran, tout de suite ici puis sur le serveur ; un échec la remet comme avant. */
  const arrange = async (list: { personId: string; position: Point | null }[], text: string) => {
    const before = places;
    applyPlaces(list);
    try {
      const { previous } = await api<{ previous: typeof list }>("/api/contacts/reseau/disposition", { body: { places: list } });
      setNotice({
        text,
        undo: async () => {
          await api("/api/contacts/reseau/disposition", { body: { places: previous } });
          applyPlaces(previous);
          setNotice({ text: "Disposition précédente rétablie." });
          router.refresh();
        },
      });
      router.refresh();
    } catch (error) {
      setPlaces(before);
      fail(error as Error);
    }
  };
  /** Un pas aux flèches : enregistré quand la main s'arrête, pas à chaque appui. */
  const nudge = (node: NetworkNode, dx: number, dy: number) => {
    const position = boundedPlace({ x: node.x + dx * 12, y: node.y + dy * 12 });
    applyPlaces([{ personId: node.id, position }]);
    if (nudges.current?.id === node.id) window.clearTimeout(nudges.current.timer);
    nudges.current = {
      id: node.id,
      timer: window.setTimeout(() => void arrange([{ personId: node.id, position }], `${node.label} : déplacée à l'écran.`), 600),
    };
  };
  const toMap = (e: ReactPointerEvent): Point | null => {
    const matrix = svg.current?.getScreenCTM()?.inverse();
    return matrix ? new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix) : null;
  };
  const movable = (n: NetworkNode) => tool !== "explorer" && n.kind === "person";
  const dragHandlers = (n: NetworkNode) =>
    movable(n)
      ? {
          onPointerDown: (e: ReactPointerEvent<SVGGElement>) => {
            if (e.button !== 0 || held?.dropped) return;
            swallowClick.current = false;
            grip.current = { id: n.id, pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
            e.currentTarget.setPointerCapture(e.pointerId);
          },
          onPointerMove: (e: ReactPointerEvent<SVGGElement>) => {
            const g = grip.current;
            if (!g || g.pointer !== e.pointerId) return;
            // Un tremblement du doigt reste un clic.
            if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
            g.moved = true;
            const at = toMap(e);
            if (at) setHeld({ id: n.id, at: boundedPlace(at), dropped: false });
            setSelected(null);
          },
          onPointerUp: (e: ReactPointerEvent<SVGGElement>) => {
            const g = grip.current;
            grip.current = null;
            if (!g?.moved) return;
            swallowClick.current = true;
            const point = toMap(e);
            if (!point) return setHeld(null);
            const at = boundedPlace(point);
            if (tool === "proximite") return setHeld({ id: n.id, at, dropped: true });
            setHeld(null);
            void arrange([{ personId: n.id, position: at }], `${n.label} : déplacée à l'écran.`);
          },
          onPointerCancel: () => {
            grip.current = null;
            setHeld(null);
          },
        }
      : {};

  const expand = async (node: NetworkNode) => {
    const more = await api<{ neighbours: NetworkNode[]; edges: NetworkEdge[]; groups: GraphGroup[] }>(
      `/api/contacts/reseau/liens?personne=${node.id}`,
    );
    const known = new Set(nodes.map((n) => n.id));
    const fresh = more.neighbours.filter((n) => !known.has(n.id));
    const spots = fanOut(node, fresh.length);
    const knownEdges = new Set(edges.map((e) => e.id));
    setExtra({
      nodes: [...extra.nodes, ...fresh.map((n, i) => ({ ...n, ...spots[i]! }))],
      edges: [...extra.edges, ...more.edges.filter((e) => !knownEdges.has(e.id))],
      groups: [...extra.groups, ...more.groups.filter((g) => !extra.groups.some((x) => x.key === g.key))],
    });
    setNotice({
      text: fresh.length
        ? `${fresh.length} relation${fresh.length > 1 ? "s" : ""} de ${node.label} ajoutée${fresh.length > 1 ? "s" : ""}.`
        : `Aucune autre relation connue pour ${node.label}.`,
    });
  };

  const attach = async (mention: NetworkNode, personId: string | null) => {
    let target = personId;
    if (!target) {
      const created = await api<{ person: { id: string } }>("/api/people", { body: { givenName: mention.label, inICloud: false } });
      target = created.person.id;
    }
    await api("/api/contacts/mentions", { body: { mentionId: mention.id, personId: target } });
    setNotice({ text: `« ${mention.label} » est rattachée à une fiche, avec ses liens.` });
    setSelected(null);
    router.refresh();
  };

  // 16E : entrer dans un groupe, en sortir, choisir celui de sa zone.
  const relate = async (work: () => Promise<{ text: string; undo?: () => Promise<unknown> }>) => {
    const { text, undo } = await work();
    setNotice({
      text,
      undo:
        undo &&
        (async () => {
          await undo();
          setNotice(null);
          router.refresh();
        }),
    });
    router.refresh();
  };
  const changeMain = (node: NetworkNode, group: string | null) =>
    relate(async () => {
      const send = (value: string | null) =>
        api<{ previous: string | null }>("/api/contacts/reseau/groupe-principal", { body: { personId: node.id, group: value } });
      const { previous } = await send(group);
      const label = groups.find((g) => g.key === group)?.label;
      return {
        text: `${node.label} : ${label ? `placée avec « ${label} »` : "groupe principal automatique"}.${node.moved ? " Sa bulle reste où tu l'as posée." : ""}`,
        undo: () => send(previous),
      };
    });

  const nodeRadius = (n: NetworkNode) => (n.kind === "me" ? 34 : n.kind === "mention" ? 13 : 18);
  const showLabel = (n: NetworkNode) =>
    n.kind !== "person" || scale >= 1.6 || (n.level !== null && n.level <= 2) || hovered === n.id || selected === n.id || mode === "person";

  const target = tool === "proximite" && held ? ringAt(held.at) : null;
  const dropped = held?.dropped ? (byId.get(held.id) ?? null) : null;
  const persons = nodes.filter((n) => n.kind === "person");

  return (
    <div className="stack">
      <form className={`cluster ${styles.filters}`} role="search" aria-label="Filtres du réseau" onSubmit={(e) => e.preventDefault()}>
        <label className="field">
          <span>Personne</span>
          <input
            className="input"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            placeholder="Chercher un nom"
          />
        </label>
        <label className="field">
          <span>Projet</span>
          <select className="select" value={filters.project} onChange={(e) => setFilters({ ...filters, project: e.target.value })}>
            <option value="">Tous</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {mode === "me" && (
          <label className="field">
            <span>Cercle ou groupe</span>
            <select className="select" value={groupFilter} onChange={(e) => setFilters({ ...filters, group: e.target.value })}>
              <option value="">Tous</option>
              {groups.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Type de lien</span>
          <select className="select" value={filters.family} onChange={(e) => setFilters({ ...filters, family: e.target.value })}>
            <option value="">Tous</option>
            {families.map((f) => (
              <option key={f} value={f}>
                {FAMILY_LABEL[f] ?? f}
              </option>
            ))}
          </select>
        </label>
      </form>

      {mode === "me" && (
        <ArrangeBar
          tool={tool}
          onTool={(next) => {
            setTool(next);
            setHeld(null);
            setSelected(null);
          }}
          canFreeze={persons.some((n) => !n.moved)}
          canReset={persons.some((n) => n.moved)}
          onFreeze={() =>
            void arrange(
              persons.filter((n) => !n.moved).map((n) => ({ personId: n.id, position: boundedPlace(n) })),
              "Disposition figée : ces bulles ne bougeront plus d'elles-mêmes.",
            )
          }
          onReset={() =>
            void arrange(
              persons.filter((n) => n.moved).map((n) => ({ personId: n.id, position: null })),
              "Bulles remises à leur place calculée.",
            )
          }
          onPlace={(person, level) => void changeLevel(person, level).catch(fail)}
        />
      )}

      <div ref={frame} className={styles.frame}>
        <div className={styles.controls} role="toolbar" aria-label="Commandes de la carte">
          <button type="button" className="btn small" onClick={() => setScale((s) => Math.min(4, s * 1.4))}>
            Zoom avant
          </button>
          <button type="button" className="btn small" onClick={() => setScale((s) => Math.max(0.6, s / 1.4))}>
            Zoom arrière
          </button>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              const target = current ?? byId.get(centerId) ?? null;
              setFocus(target ? { x: target.x, y: target.y } : { x: 0, y: 0 });
            }}
          >
            Recentrer
          </button>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              setScale(1);
              setFocus({ x: 0, y: 0 });
            }}
          >
            Ajuster
          </button>
          {mode === "me" && (
            <Link
              className="btn small"
              href="/contacts/reseau/evolution"
              onClick={() => keepView({ scale, focus, filters, colorBy, dimension })}
            >
              Évolution
            </Link>
          )}
        </div>

        <svg
          ref={svg}
          viewBox={viewBox}
          className={styles.svg}
          role="group"
          aria-label={mode === "me" ? "Carte de ton réseau" : "Carte des relations de la fiche"}
        >
          <defs>
            <clipPath id="portrait-rond" clipPathUnits="objectBoundingBox">
              <circle cx={0.5} cy={0.5} r={0.5} />
            </clipPath>
          </defs>
          {zones.map((z) => {
            const importance = groups.find((g) => g.key === z.key)?.importance[dimension];
            const color = colorOfGroup(z.key);
            const dash = importance ? DASH[importance] : null;
            return (
              <g key={z.key} opacity={filtering && groupFilter && groupFilter !== z.key ? 0.25 : 1}>
                <path
                  d={z.path}
                  fill={color}
                  fillOpacity={0.07}
                  stroke={color}
                  strokeOpacity={0.55}
                  strokeWidth={dash?.width ?? 1}
                  strokeDasharray={dash?.dash}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fillRule="evenodd"
                />
                <text x={z.labelX} y={z.labelY} textAnchor="middle" className={styles.zoneLabel}>
                  {z.label} · {z.count}
                </text>
              </g>
            );
          })}
          {rings.map((r) => (
            <g key={r.level}>
              <circle
                r={r.radius}
                fill="none"
                stroke={target === r.level ? "var(--accent)" : "var(--border)"}
                strokeWidth={target === r.level ? 4 : 1}
                strokeDasharray={target === r.level ? undefined : "2 6"}
              />
              <text x={0} y={-r.radius + 12} textAnchor="middle" className={styles.ringLabel} data-target={target === r.level || undefined}>
                {r.label}
              </text>
            </g>
          ))}
          {edges.map((e) => {
            const a = byId.get(e.a);
            const b = byId.get(e.b);
            if (!a || !b) return null;
            const on = activeEdge === e.id;
            return (
              <g key={e.id} opacity={activeEdge && !on ? 0.2 : e.ended ? 0.45 : 1}>
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={on ? "var(--accent)" : "var(--text-soft)"}
                  strokeWidth={on ? 1.5 : 1}
                  strokeDasharray={e.ended ? "4 4" : undefined}
                />
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="transparent"
                  strokeWidth={14}
                  tabIndex={0}
                  role="img"
                  aria-label={`${e.text}. ${e.detail}`}
                  className={styles.hit}
                  onMouseEnter={() => setActiveEdge(e.id)}
                  onMouseLeave={() => setActiveEdge(null)}
                  onFocus={() => setActiveEdge(e.id)}
                  onBlur={() => setActiveEdge(null)}
                  onClick={() => setActiveEdge(e.id)}
                />
              </g>
            );
          })}
          {nodes.map((n) => {
            const r = nodeRadius(n);
            const dim = (filtering && !matches(n)) || (lit && !lit.has(n.id));
            const segments = n.groups.slice(0, 4);
            return (
              <g key={n.id}>
                <g
                  transform={`translate(${n.x} ${n.y})`}
                  opacity={dim ? 0.22 : 1}
                  tabIndex={0}
                  role="button"
                  aria-label={`${n.label}${n.kind === "me" ? "" : `, ${n.level ? LEVEL_LABEL[n.level] : n.kind === "mention" ? "mention sans fiche" : UNKNOWN_LABEL}`}${n.moved ? ", place choisie à l'écran" : ""}`}
                  aria-pressed={selected === n.id}
                  className={styles.node}
                  data-movable={movable(n) || undefined}
                  {...dragHandlers(n)}
                  onClick={() => {
                    if (swallowClick.current) swallowClick.current = false;
                    else setSelected(selected === n.id ? null : n.id);
                  }}
                  onKeyDown={(e) => {
                    const step = tool === "organiser" && n.kind === "person" ? ARROWS[e.key] : undefined;
                    if (step) {
                      e.preventDefault();
                      nudge(n, step[0] * (e.shiftKey ? 4 : 1), step[1] * (e.shiftKey ? 4 : 1));
                    }
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelected(selected === n.id ? null : n.id);
                    }
                  }}
                  onMouseEnter={() => setHovered(n.id)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(n.id)}
                  onBlur={() => setHovered(null)}
                >
                  <circle r={Math.max(22, r)} fill="transparent" />
                  {segments.length > 1 &&
                    segments.map((g, i) => {
                      const a0 = (i / segments.length) * Math.PI * 2 - Math.PI / 2;
                      const a1 = ((i + 1) / segments.length) * Math.PI * 2 - Math.PI / 2;
                      const R = r + 3.5;
                      return (
                        <path
                          key={g}
                          d={`M ${R * Math.cos(a0)} ${R * Math.sin(a0)} A ${R} ${R} 0 0 1 ${R * Math.cos(a1)} ${R * Math.sin(a1)}`}
                          fill="none"
                          stroke={colorOfGroup(g)}
                          strokeWidth={3}
                        />
                      );
                    })}
                  <circle
                    r={r}
                    fill={n.kind === "mention" ? "var(--panel)" : n.kind === "me" ? "var(--accent)" : "var(--panel-raised)"}
                    stroke={colorOf(n)}
                    strokeWidth={n.manual ? 3 : n.kind === "mention" ? 1.2 : 2}
                    strokeDasharray={n.kind === "mention" ? "3 3" : undefined}
                  />
                </g>
                {/* Les textes vivent à côté du bouton : son nom accessible reste « nom, couronne ». */}
                <g transform={`translate(${n.x} ${n.y})`} opacity={dim ? 0.22 : 1} aria-hidden="true" className={styles.labels}>
                  {n.photo && n.kind === "person" ? (
                    <image
                      href={n.photo}
                      x={-r + 1}
                      y={-r + 1}
                      width={2 * r - 2}
                      height={2 * r - 2}
                      preserveAspectRatio="xMidYMid slice"
                      clipPath="url(#portrait-rond)"
                    />
                  ) : (
                    <text
                      aria-hidden="true"
                      textAnchor="middle"
                      dy="0.35em"
                      className={n.kind === "me" ? styles.meInitials : styles.initials}
                    >
                      {n.kind === "me" ? "Toi" : n.initials}
                    </text>
                  )}
                  {/* Une bulle déplacée ou figée le dit : sa distance ne se lit plus. */}
                  {n.moved && <rect x={r * 0.55} y={-r - 3} width={8} height={8} rx={2} className={styles.pinned} />}
                  {showLabel(n) && n.kind !== "me" && (
                    <text aria-hidden="true" y={r + 13} textAnchor="middle" className={styles.name}>
                      {n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}
                    </text>
                  )}
                </g>
              </g>
            );
          })}
        </svg>

        {edge && (
          <div
            className={styles.tip}
            role="status"
            style={toScreen((byId.get(edge.a)!.x + byId.get(edge.b)!.x) / 2, (byId.get(edge.a)!.y + byId.get(edge.b)!.y) / 2)}
          >
            <strong>{edge.text}</strong>
            <span>{edge.detail}</span>
          </div>
        )}

        {held?.dropped && dropped && target && (
          <DropCard
            key={dropped.id}
            label={dropped.label}
            from={dropped.level}
            level={target}
            style={beside(held.at)}
            onCancel={() => setHeld(null)}
            onConfirm={(keepPlace) =>
              void changeLevel(dropped, target, keepPlace && target < 5 ? held.at : null)
                .catch(fail)
                .finally(() => setHeld(null))
            }
          />
        )}

        {current && !held && (
          // La clé change avec la bulle : le choix entamé pour l'une ne passe pas à l'autre.
          <NodeCard
            key={current.id}
            node={current}
            mode={mode}
            groups={groups}
            projects={projects}
            circles={circles}
            onMember={(circle, add) => void relate(() => changeMember(circle, current, add)).catch(fail)}
            onMain={(group) => void changeMain(current, group).catch(fail)}
            people={people ?? []}
            style={beside(current)}
            onClose={() => setSelected(null)}
            onRecentre={() => setFocus({ x: current.x, y: current.y })}
            onLevel={(level) => void changeLevel(current, level).catch(fail)}
            onExpand={() => void expand(current).catch(fail)}
            onAttach={(personId) => void attach(current, personId).catch(fail)}
            centerId={centerId}
            onMove={tool === "organiser" ? (dx, dy) => nudge(current, dx, dy) : undefined}
            onResetPlace={() => void arrange([{ personId: current.id, position: null }], `${current.label} : remise à sa place calculée.`)}
          />
        )}

        <details className={styles.legend}>
          <summary>Légende</summary>
          {mode === "me" && (
            <p className="tiny">
              Distance au centre : la proximité suggérée ou choisie avec toi. Une bordure épaisse : couronne choisie à la main. Un petit
              carré : bulle déplacée ou figée, sa distance ne dit plus sa proximité.
            </p>
          )}
          {mode === "person" && (
            <p className="tiny">Distance au centre : les liens connus de cette personne (premier degré, puis ce que tu développes).</p>
          )}
          <fieldset className={styles.legendSet}>
            <legend className="tiny">Couleur</legend>
            {(["cercle", "projet", "relation"] as ColorBy[]).map((c) => (
              <label key={c} className="toggle tiny">
                <input type="radio" name="couleur" checked={colorBy === c} onChange={() => setColorBy(c)} />
                {c === "cercle" ? "Cercle" : c === "projet" ? "Projet" : "Relation"}
              </label>
            ))}
          </fieldset>
          <ul className={styles.legendList}>
            {(colorBy === "cercle"
              ? groups.map((g) => ({ key: g.key, label: g.label, color: colorOfGroup(g.key) }))
              : colorBy === "projet"
                ? projects.map((p) => ({ key: p.id, label: p.label, color: p.color }))
                : families.map((f, i) => ({ key: f, label: FAMILY_LABEL[f] ?? f, color: i < PALETTE.length ? PALETTE[i]! : OTHER }))
            ).map((entry) => (
              <li key={entry.key}>
                <span className={styles.swatch} style={{ background: entry.color }} aria-hidden="true" />
                {entry.label}
              </li>
            ))}
          </ul>
          {mode === "me" && (
            <>
              <label className="field tiny">
                <span>Importance des groupes montrée</span>
                <select className="select" value={dimension} onChange={(e) => setDimension(e.target.value as Dimension)}>
                  {(Object.keys(DIMENSION_LABEL) as Dimension[]).map((d) => (
                    <option key={d} value={d}>
                      {DIMENSION_LABEL[d]}
                    </option>
                  ))}
                </select>
              </label>
              <ul className={styles.legendList}>
                {(Object.keys(DASH) as Importance[]).map((i) => (
                  <li key={i}>
                    <svg width="40" height="10" aria-hidden="true">
                      <line
                        x1="2"
                        y1="5"
                        x2="38"
                        y2="5"
                        stroke="currentColor"
                        strokeWidth={DASH[i].width}
                        strokeDasharray={DASH[i].dash}
                        strokeLinecap="round"
                      />
                    </svg>
                    {DASH[i].label}
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      </div>

      <p role="status" className="tiny" aria-live="polite">
        {notice?.text}{" "}
        {notice?.undo && (
          <button type="button" className="btn small" onClick={() => void notice.undo!().catch(fail)}>
            Annuler
          </button>
        )}
      </p>
    </div>
  );
}

function NodeCard({
  node,
  mode,
  groups,
  projects,
  circles,
  onMember,
  onMain,
  people,
  style,
  onClose,
  onRecentre,
  onLevel,
  onExpand,
  onAttach,
  centerId,
  onMove,
  onResetPlace,
}: {
  node: NetworkNode;
  mode: "me" | "person";
  groups: GraphGroup[];
  projects: { id: string; label: string }[];
  circles: NetworkCircle[];
  onMember: (circle: NetworkCircle, add: boolean) => void;
  onMain: (group: string | null) => void;
  people: { id: string; label: string }[];
  style: CSSProperties;
  onClose: () => void;
  onRecentre: () => void;
  onLevel: (level: Level | null) => void;
  onExpand: () => void;
  onAttach: (personId: string | null) => void;
  centerId: string;
  /** Mode Organiser seulement. */
  onMove?: (dx: number, dy: number) => void;
  onResetPlace: () => void;
}) {
  const [target, setTarget] = useState<string>(node.manual && node.level ? String(node.level) : "auto");
  const [choice, setChoice] = useState("");
  const groupLabel = (key: string) => groups.find((g) => g.key === key)?.label ?? key;
  const projectLabel = (id: string) => projects.find((p) => p.id === id)?.label ?? id;
  const wanted: Level | null = target === "auto" ? null : (Number(target) as Level);
  const unchanged = target === (node.manual && node.level ? String(node.level) : "auto");
  return (
    <section className={styles.card} style={style} aria-label={`Fiche compacte : ${node.label}`}>
      <div className="row">
        <strong>{node.kind === "me" ? "Toi" : node.label}</strong>
        <button type="button" className="btn small" onClick={onClose}>
          Fermer
        </button>
      </div>
      {node.detail && <p className="tiny muted">{node.detail}</p>}
      {node.kind === "person" && (
        <>
          {mode === "me" && (
            <p className="tiny">
              {node.level ? LEVEL_LABEL[node.level] : UNKNOWN_LABEL}
              {node.manual ? " · choisie à la main" : " · suggestion"}
            </p>
          )}
          {onMove && <MovePad label={node.label} moved={Boolean(node.moved)} onMove={onMove} onReset={onResetPlace} />}
          {node.groups.length > 0 && <p className="tiny">Groupes : {node.groups.map(groupLabel).join(", ")}</p>}
          {mode === "me" && <NodeCircles node={node} circles={circles} groupLabel={groupLabel} onMember={onMember} onMain={onMain} />}
          {node.projects.length > 0 && <p className="tiny">Projets : {node.projects.map(projectLabel).join(", ")}</p>}
          <p className="tiny">{node.lastMet ? `Dernière rencontre confirmée : ${node.lastMet}` : "Aucune rencontre confirmée."}</p>
          {node.reasons.length > 0 && (
            <details>
              <summary className="tiny">Pourquoi ici ?</summary>
              <ul className="tiny">
                {node.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <p className="tiny muted">Non relevés : {node.missing.join(", ")}. Un canal manquant ne compte pas pour zéro.</p>
            </details>
          )}
          <div className="cluster">
            <Link className="btn small" href={`/contacts/${node.id}`}>
              Voir la fiche
            </Link>
            {node.id !== centerId && (
              <Link className="btn small" href={`/contacts/${node.id}?fiche=relationnelle`}>
                Recentrer
              </Link>
            )}
            <Link className="btn small" href={`/contacts/${node.id}?fiche=relationnelle#relations`}>
              Modifier le lien
            </Link>
            {mode === "person" && node.id !== centerId && (
              <button type="button" className="btn small" onClick={onExpand}>
                Montrer ses relations
              </button>
            )}
          </div>
          {mode === "me" && (
            <form
              className="stack"
              style={{ gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                onLevel(wanted);
              }}
            >
              <label className="field tiny">
                <span>Modifier la proximité</span>
                <select className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="auto">Suggestion de SYLAS{node.suggestedLevel ? ` (${LEVEL_LABEL[node.suggestedLevel]})` : ""}</option>
                  {([1, 2, 3, 4, 5] as Level[]).map((l) => (
                    <option key={l} value={l}>
                      {LEVEL_LABEL[l]}
                    </option>
                  ))}
                </select>
              </label>
              {!unchanged && (
                <p className="tiny">
                  Passera dans « {wanted ? LEVEL_LABEL[wanted] : node.suggestedLevel ? LEVEL_LABEL[node.suggestedLevel] : UNKNOWN_LABEL} »
                  {wanted ? ", fixée même sans échanges." : "."} Aucun lien ni étiquette ne change.
                </p>
              )}
              <button type="submit" className="btn small primary" disabled={unchanged}>
                Confirmer
              </button>
            </form>
          )}
        </>
      )}
      {node.kind === "mention" && (
        <div className="stack" style={{ gap: 6 }}>
          <p className="tiny">Mention sans fiche : seuls son libellé et ses liens sont connus.</p>
          {people.length > 0 && (
            <label className="field tiny">
              <span>Rattacher à une fiche</span>
              <select className="select" value={choice} onChange={(e) => setChoice(e.target.value)}>
                <option value="">Choisir…</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="cluster">
            {choice && (
              <button type="button" className="btn small primary" onClick={() => onAttach(choice)}>
                Rattacher
              </button>
            )}
            <button type="button" className="btn small" onClick={() => onAttach(null)}>
              Créer une fiche
            </button>
          </div>
        </div>
      )}
      {node.kind === "me" && (
        <div className="cluster">
          <button type="button" className="btn small" onClick={onRecentre}>
            Recentrer sur toi
          </button>
        </div>
      )}
    </section>
  );
}
