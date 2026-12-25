"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dimension, Importance, NetworkEdge, NetworkNode, NetworkZone } from "@/domains/crm/network";
import { fanOut } from "@/domains/crm/network-layout";
import { LEVEL_LABEL, UNKNOWN_LABEL, type Level } from "@/domains/crm/network-proximity";
import { api } from "../use-api";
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
  groups,
  projects,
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
  centerId: string;
  /** Fiches proposées pour rattacher une mention (vue d'une fiche). */
  people?: { id: string; label: string }[];
}) {
  const router = useRouter();
  const frame = useRef<HTMLDivElement>(null);
  // Ce que « Montrer ses relations » ajoute ; le reste vient du serveur (relu après chaque changement).
  const [extra, setExtra] = useState<{ nodes: NetworkNode[]; edges: NetworkEdge[] }>({ nodes: [], edges: [] });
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
    return [...initialNodes, ...extra.nodes.filter((n) => !known.has(n.id))];
  }, [initialNodes, extra.nodes]);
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
  const matches = (n: NetworkNode) =>
    n.kind === "me" ||
    ((!filters.q || n.label.toLowerCase().includes(filters.q.toLowerCase())) &&
      (!filters.project || n.projects.includes(filters.project)) &&
      (!filters.group || n.groups.includes(filters.group)) &&
      (!filters.family || n.families.includes(filters.family)));
  const filtering = Boolean(filters.q || filters.project || filters.group || filters.family);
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

  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelected(null);
        setActiveEdge(null);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  const changeLevel = async (node: NetworkNode, level: Level | null) => {
    const result = await api<{ previous: Level | null }>("/api/contacts/reseau/proximite", { body: { personId: node.id, level } });
    const previous = result.previous;
    setNotice({
      text: level ? `${node.label} : placée dans « ${LEVEL_LABEL[level]} ».` : `${node.label} : rendue à la suggestion.`,
      undo: async () => {
        await api("/api/contacts/reseau/proximite", { body: { personId: node.id, level: previous } });
        setNotice({ text: "Place précédente rétablie." });
        router.refresh();
      },
    });
    setSelected(null);
    router.refresh();
  };

  const expand = async (node: NetworkNode) => {
    const more = await api<{ neighbours: NetworkNode[]; edges: NetworkEdge[] }>(`/api/contacts/reseau/liens?personne=${node.id}`);
    const known = new Set(nodes.map((n) => n.id));
    const fresh = more.neighbours.filter((n) => !known.has(n.id));
    const spots = fanOut(node, fresh.length);
    const knownEdges = new Set(edges.map((e) => e.id));
    setExtra({
      nodes: [...extra.nodes, ...fresh.map((n, i) => ({ ...n, ...spots[i]! }))],
      edges: [...extra.edges, ...more.edges.filter((e) => !knownEdges.has(e.id))],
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

  const nodeRadius = (n: NetworkNode) => (n.kind === "me" ? 34 : n.kind === "mention" ? 13 : 18);
  const showLabel = (n: NetworkNode) =>
    n.kind !== "person" || scale >= 1.6 || (n.level !== null && n.level <= 2) || hovered === n.id || selected === n.id || mode === "person";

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
            <span>Cercle</span>
            <select className="select" value={filters.group} onChange={(e) => setFilters({ ...filters, group: e.target.value })}>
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
              <g key={z.key} opacity={filtering && filters.group && filters.group !== z.key ? 0.25 : 1}>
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
              <circle r={r.radius} fill="none" stroke="var(--border)" strokeDasharray="2 6" />
              <text x={0} y={-r.radius + 12} textAnchor="middle" className={styles.ringLabel}>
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
                  aria-label={`${n.label}${n.kind === "me" ? "" : `, ${n.level ? LEVEL_LABEL[n.level] : n.kind === "mention" ? "mention sans fiche" : UNKNOWN_LABEL}`}`}
                  aria-pressed={selected === n.id}
                  className={styles.node}
                  onClick={() => setSelected(selected === n.id ? null : n.id)}
                  onKeyDown={(e) => {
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

        {current && (
          <NodeCard
            node={current}
            mode={mode}
            groups={groups}
            projects={projects}
            people={people ?? []}
            style={toScreen(current.x, current.y)}
            onClose={() => setSelected(null)}
            onRecentre={() => setFocus({ x: current.x, y: current.y })}
            onLevel={(level) => void changeLevel(current, level).catch((e: Error) => setNotice({ text: e.message }))}
            onExpand={() => void expand(current).catch((e: Error) => setNotice({ text: e.message }))}
            onAttach={(personId) => void attach(current, personId).catch((e: Error) => setNotice({ text: e.message }))}
            centerId={centerId}
          />
        )}

        <details className={styles.legend}>
          <summary>Légende</summary>
          {mode === "me" && (
            <p className="tiny">
              Distance au centre : la proximité suggérée ou choisie avec toi. Une bordure épaisse : couronne choisie à la main.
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
          <button
            type="button"
            className="btn small"
            onClick={() => void notice.undo!().catch((e: Error) => setNotice({ text: e.message }))}
          >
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
  people,
  style,
  onClose,
  onRecentre,
  onLevel,
  onExpand,
  onAttach,
  centerId,
}: {
  node: NetworkNode;
  mode: "me" | "person";
  groups: GraphGroup[];
  projects: { id: string; label: string }[];
  people: { id: string; label: string }[];
  style: { left: number; top: number };
  onClose: () => void;
  onRecentre: () => void;
  onLevel: (level: Level | null) => void;
  onExpand: () => void;
  onAttach: (personId: string | null) => void;
  centerId: string;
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
          {node.groups.length > 0 && <p className="tiny">Groupes : {node.groups.map(groupLabel).join(", ")}</p>}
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
