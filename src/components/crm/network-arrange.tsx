"use client";

import { useState, type CSSProperties } from "react";
import { LEVEL_LABEL, type Level } from "@/domains/crm/network-proximity";
import styles from "./network.module.css";
import { NodePicker, type PickedNode } from "./node-picker";

/**
 * Communication V7, étape 16C (C10) : deux gestes qu'il ne faut pas confondre. « Organiser » ne change que la place d'une
 * bulle à l'écran ; « Modifier la proximité » change sa couronne, après confirmation. Chaque glisser a son équivalent au
 * clavier et au simple clic (fenêtre de la bulle, ou recherche ci-dessous).
 */
export type Tool = "explorer" | "organiser" | "proximite";
const TOOLS: Record<Tool, { label: string; hint: string }> = {
  explorer: { label: "Explorer", hint: "" },
  organiser: {
    label: "Organiser",
    hint: "Glisse une bulle, ou choisis-la et déplace-la avec les flèches. Seule sa place à l'écran change, pas sa proximité.",
  },
  proximite: {
    label: "Modifier la proximité",
    hint: "Glisse une bulle vers une autre couronne : rien n'est enregistré avant ta confirmation. Les liens et étiquettes ne changent pas.",
  },
};
const LEVELS: Level[] = [1, 2, 3, 4, 5];

export function ArrangeBar({
  tool,
  onTool,
  canFreeze,
  canReset,
  onFreeze,
  onReset,
  onPlace,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  canFreeze: boolean;
  canReset: boolean;
  onFreeze: () => void;
  onReset: () => void;
  onPlace: (person: { id: string; label: string }, level: Level) => void;
}) {
  const [person, setPerson] = useState<PickedNode | null>(null);
  const [level, setLevel] = useState<Level>(3);
  // Une recherche vide après chaque placement.
  const [round, setRound] = useState(0);
  return (
    <div className={styles.arrange}>
      <div className="cluster">
        <div className="segmented" role="group" aria-label="Mode de la carte">
          {(Object.keys(TOOLS) as Tool[]).map((t) => (
            <button key={t} type="button" aria-pressed={tool === t} onClick={() => onTool(t)}>
              {TOOLS[t].label}
            </button>
          ))}
        </div>
        {tool === "organiser" && (
          <>
            <button type="button" className="btn" disabled={!canFreeze} onClick={onFreeze}>
              Figer la disposition
            </button>
            <button type="button" className="btn" disabled={!canReset} onClick={onReset}>
              Tout remettre en place
            </button>
          </>
        )}
      </div>
      {TOOLS[tool].hint && <p className="tiny soft">{TOOLS[tool].hint}</p>}
      {tool === "proximite" && (
        <form
          className={`cluster ${styles.filters}`}
          aria-label="Placer une personne par son nom"
          onSubmit={(e) => {
            e.preventDefault();
            if (!person) return;
            onPlace(person, level);
            setPerson(null);
            setRound(round + 1);
          }}
        >
          <div className={styles.grow}>
            <NodePicker
              key={round}
              label="Placer aussi quelqu'un qui n'est pas sur la carte"
              value={person}
              onChange={setPerson}
              organizations={false}
              mentions={false}
              exclude="moi"
            />
          </div>
          <label className="field">
            <span>Couronne</span>
            <select className="select" value={level} onChange={(e) => setLevel(Number(e.target.value) as Level)}>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {LEVEL_LABEL[l]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn primary" disabled={!person}>
            Placer
          </button>
        </form>
      )}
    </div>
  );
}

/** La couronne visée par un dépôt, à confirmer. */
export function DropCard({
  label,
  from,
  level,
  style,
  onConfirm,
  onCancel,
}: {
  label: string;
  from: Level | null;
  level: Level;
  style: CSSProperties;
  onConfirm: (keepPlace: boolean) => void;
  onCancel: () => void;
}) {
  const [keep, setKeep] = useState(false);
  return (
    <form
      className={styles.card}
      style={style}
      aria-label={`Confirmer la proximité de ${label}`}
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm(keep);
      }}
    >
      <strong>
        {from === level ? `Fixer ${label} dans « ${LEVEL_LABEL[level]} » ?` : `Placer ${label} dans « ${LEVEL_LABEL[level]} » ?`}
      </strong>
      <p className="tiny">
        Cette couronne tiendra même sans échanges. Aucun lien ni étiquette ne change.
        {level === 5 ? " Cette couronne n'est pas dessinée : la personne sera dans la liste, sous la carte." : ""}
      </p>
      {level < 5 && (
        <label className="toggle tiny">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Garder exactement cette place à l&apos;écran
        </label>
      )}
      <div className="cluster">
        <button type="submit" className="btn small primary" autoFocus>
          Confirmer
        </button>
        <button type="button" className="btn small" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}

const STEPS = [
  ["←", "vers la gauche", -1, 0],
  ["↑", "vers le haut", 0, -1],
  ["↓", "vers le bas", 0, 1],
  ["→", "vers la droite", 1, 0],
] as const;
export const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowRight: [1, 0],
};

/** Déplacer sans glisser, depuis la fenêtre d'une bulle. */
export function MovePad({
  label,
  moved,
  onMove,
  onReset,
}: {
  label: string;
  moved: boolean;
  onMove: (dx: number, dy: number) => void;
  onReset: () => void;
}) {
  return (
    <div className={`cluster ${styles.pad}`} role="group" aria-label={`Déplacer ${label}`}>
      {STEPS.map(([sign, text, dx, dy]) => (
        <button key={sign} type="button" className="btn small" aria-label={`Déplacer ${text}`} onClick={() => onMove(dx, dy)}>
          {sign}
        </button>
      ))}
      {moved && (
        <button type="button" className="btn small" onClick={onReset}>
          Remettre à sa place
        </button>
      )}
    </div>
  );
}
