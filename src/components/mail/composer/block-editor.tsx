"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ComposeBlock, ComposeDoc } from "@/domains/mail/compose-doc";
import { ButtonPanel, ButtonPreview, emptyButton, type ButtonDraft } from "./button-panel";

/**
 * L'éditeur de blocs de la fenêtre de rédaction (Communication V7, 11.1 et 11.2). Des paragraphes et des boutons,
 * chacun avec son identifiant stable. Trois entrées vers le même bouton : le + en marge d'un paragraphe, « /bouton »
 * sur une ligne vide, et « Insérer un bouton » dans la barre (`insertSignal`). Chaque bloc a sa poignée à six points :
 * glisser vers un trait d'insertion de 2 px, ou flèches haut et bas au clavier. La dernière manipulation se défait.
 */
const newId = () => `b-${Math.random().toString(36).slice(2, 10)}`;
const SLASH = "/bouton";

type Panel = { mode: "insert"; at: number; replace: boolean } | { mode: "edit"; id: string };

export function BlockEditor({
  doc,
  onChange,
  insertSignal,
  label,
}: {
  doc: ComposeDoc;
  onChange: (doc: ComposeDoc) => void;
  /** Change à chaque clic sur « Insérer un bouton » dans la barre de rédaction. */
  insertSignal: number;
  label: string;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [focused, setFocused] = useState(0);
  const [history, setHistory] = useState<ComposeDoc[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");
  const lastSignal = useRef(insertSignal);
  const refs = useRef(new Map<string, HTMLElement>());

  // « Insérer un bouton » dans la barre : après le bloc où était le curseur.
  useEffect(() => {
    if (insertSignal === lastSignal.current) return;
    lastSignal.current = insertSignal;
    setPanel({ mode: "insert", at: Math.min(focused + 1, doc.blocks.length), replace: false });
  }, [insertSignal, focused, doc.blocks.length]);

  /** Une manipulation de bloc : gardée pour « Annuler la dernière action ». */
  const manipulate = (blocks: ComposeBlock[], message: string) => {
    setHistory((h) => [...h.slice(-19), doc]);
    onChange({ ...doc, blocks });
    setAnnounce(message);
  };
  const setText = (id: string, text: string) =>
    onChange({ ...doc, blocks: doc.blocks.map((b) => (b.id === id && b.type === "paragraph" ? { ...b, text } : b)) });
  const move = (index: number, to: number) => {
    if (to < 0 || to >= doc.blocks.length || to === index) return;
    const blocks = [...doc.blocks];
    const [moved] = blocks.splice(index, 1);
    blocks.splice(to, 0, moved!);
    manipulate(blocks, to < index ? "Bloc monté." : "Bloc descendu.");
    requestAnimationFrame(() => refs.current.get(moved!.id)?.focus());
  };
  const submitButton = (button: ButtonDraft) => {
    if (!panel) return;
    if (panel.mode === "edit") {
      manipulate(
        doc.blocks.map((b) => (b.id === panel.id ? { ...b, ...button, type: "button" as const, id: b.id } : b)),
        "Bouton modifié.",
      );
      setSelected(panel.id);
    } else {
      const block: ComposeBlock = { id: newId(), type: "button", ...button };
      const blocks = [...doc.blocks];
      if (panel.replace) blocks.splice(panel.at, 1, block);
      else blocks.splice(panel.at, 0, block);
      manipulate(blocks, "Bouton inséré.");
      setSelected(block.id);
    }
    setPanel(null);
  };
  const paragraphKeys = (e: KeyboardEvent<HTMLTextAreaElement>, index: number, text: string) => {
    // « /bouton » seul sur sa ligne, puis Entrée : le panneau s'ouvre et remplace la commande.
    if (e.key === "Enter" && !e.shiftKey && text.trim() === SLASH) {
      e.preventDefault();
      setPanel({ mode: "insert", at: index, replace: true });
    }
  };

  const insertion = (at: number) => <div className={dropAt === at ? "block-drop active" : "block-drop"} aria-hidden="true" />;

  return (
    <div className="block-editor" role="group" aria-label={label}>
      <p className="sr" aria-live="polite">
        {announce}
      </p>
      {history.length > 0 && (
        <button
          type="button"
          className="btn small block-undo"
          onClick={() => {
            const previous = history.at(-1)!;
            setHistory((h) => h.slice(0, -1));
            onChange(previous);
            setAnnounce("Dernière action annulée.");
          }}
        >
          Annuler la dernière action
        </button>
      )}
      {doc.blocks.map((block, index) => (
        <div key={block.id}>
          {insertion(index)}
          <div
            className="block-row"
            data-type={block.type}
            data-selected={selected === block.id ? "yes" : undefined}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              setDropAt(e.clientY < rect.top + rect.height / 2 ? index : index + 1);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging === null || dropAt === null) return;
              const from = doc.blocks.findIndex((b) => b.id === dragging);
              move(from, dropAt > from ? dropAt - 1 : dropAt);
              setDragging(null);
              setDropAt(null);
            }}
          >
            <div className="block-gutter">
              <button
                type="button"
                className="block-handle"
                draggable
                aria-label={`Déplacer le bloc ${index + 1} (flèches haut et bas)`}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", block.id);
                  setDragging(block.id);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setDropAt(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    move(index, index + (e.key === "ArrowUp" ? -1 : 1));
                  }
                }}
              >
                <span aria-hidden="true">⠿</span>
              </button>
              {block.type === "paragraph" && (
                <button
                  type="button"
                  className="block-plus"
                  aria-label={`Insérer un bouton après le paragraphe ${index + 1}`}
                  onClick={() => setPanel({ mode: "insert", at: index + 1, replace: false })}
                >
                  <span aria-hidden="true">+</span>
                </button>
              )}
            </div>
            {block.type === "paragraph" ? (
              <div className="block-body">
                <textarea
                  ref={(el) => {
                    if (el) refs.current.set(block.id, el);
                  }}
                  className="block-text"
                  aria-label={`Paragraphe ${index + 1}`}
                  rows={Math.max(2, block.text.split("\n").length)}
                  value={block.text}
                  placeholder={index === 0 ? "Écris ton message… (« /bouton » pour insérer un bouton)" : ""}
                  onFocus={() => {
                    setFocused(index);
                    setSelected(null);
                  }}
                  onChange={(e) => setText(block.id, e.target.value)}
                  onKeyDown={(e) => paragraphKeys(e, index, block.text)}
                />
                {SLASH.startsWith(block.text.trim()) && block.text.trim().startsWith("/") && (
                  <p className="tiny block-slash" role="status">
                    Entrée : insérer un bouton · Échap : continuer à écrire
                  </p>
                )}
              </div>
            ) : (
              <div className="block-body">
                <div
                  ref={(el) => {
                    if (el) refs.current.set(block.id, el);
                  }}
                  className="block-button"
                  tabIndex={0}
                  role="button"
                  aria-pressed={selected === block.id}
                  aria-label={`Bouton « ${block.label} » vers ${block.href}`}
                  onFocus={() => setFocused(index)}
                  onClick={() => setSelected(block.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelected(block.id);
                    }
                  }}
                >
                  <ButtonPreview button={block} />
                </div>
                {selected === block.id && (
                  <div className="cluster block-tools" role="toolbar" aria-label={`Actions du bouton « ${block.label} »`}>
                    <button type="button" className="btn small" onClick={() => setPanel({ mode: "edit", id: block.id })}>
                      Modifier
                    </button>
                    <button type="button" className="btn small" onClick={() => window.open(block.href, "_blank", "noopener,noreferrer")}>
                      Tester le lien
                    </button>
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => {
                        const copy = { ...block, id: newId() };
                        const blocks = [...doc.blocks];
                        blocks.splice(index + 1, 0, copy);
                        manipulate(blocks, "Bouton dupliqué.");
                        setSelected(copy.id);
                      }}
                    >
                      Dupliquer
                    </button>
                    <button type="button" className="btn small" disabled={index === 0} onClick={() => move(index, index - 1)}>
                      Monter
                    </button>
                    <button
                      type="button"
                      className="btn small"
                      disabled={index === doc.blocks.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      Descendre
                    </button>
                    <button
                      type="button"
                      className="btn small danger"
                      onClick={() => {
                        manipulate(
                          doc.blocks.filter((b) => b.id !== block.id),
                          "Bouton supprimé.",
                        );
                        setSelected(null);
                      }}
                    >
                      Supprimer
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          {panel &&
            ((panel.mode === "edit" && panel.id === block.id) ||
              (panel.mode === "insert" && (panel.replace ? panel.at === index : panel.at === index + 1))) && (
              <ButtonPanel
                mode={panel.mode}
                initial={panel.mode === "edit" && block.type === "button" ? block : emptyButton()}
                onCancel={() => setPanel(null)}
                onSubmit={submitButton}
              />
            )}
        </div>
      ))}
      {insertion(doc.blocks.length)}
      {panel?.mode === "insert" && !panel.replace && panel.at === 0 && doc.blocks.length === 0 && (
        <ButtonPanel mode="insert" initial={emptyButton()} onCancel={() => setPanel(null)} onSubmit={submitButton} />
      )}
      <button
        type="button"
        className="btn small block-add-paragraph"
        onClick={() => manipulate([...doc.blocks, { id: newId(), type: "paragraph", text: "" }], "Paragraphe ajouté.")}
      >
        Ajouter un paragraphe
      </button>
    </div>
  );
}
