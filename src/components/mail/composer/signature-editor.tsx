"use client";

import { useRef, useState, type MouseEvent } from "react";
import {
  hasMark,
  linkExtent,
  normalizeRuns,
  patchRange,
  plainText,
  replaceRange,
  sliceRuns,
  SIGNATURE_MAX,
  TEXT_COLORS,
  toggleMark,
  type Mark,
  type Run,
} from "@/domains/mail/compose-doc";
import { LinkPanel } from "./format-bar";
import { RichBlock } from "./rich-block";
import styles from "./signature-editor.module.css";

/**
 * L'éditeur d'une signature (V7 11.3, étape 13A) : le même texte enrichi que la fenêtre de rédaction, réduit à ce qui
 * sert à une signature — gras, italique, souligné, petite taille, couleur, lien. Pas d'image ni de tableau.
 */
const MARKS: { mark: Mark; label: string; short: string }[] = [
  { mark: "b", label: "Gras", short: "G" },
  { mark: "i", label: "Italique", short: "I" },
  { mark: "u", label: "Souligné", short: "S" },
];
const keep = (e: MouseEvent) => e.preventDefault();
type Sel = { start: number; end: number };

export function SignatureEditor({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Run[];
  onChange: (next: { body: string; runs: Run[] }) => void;
}) {
  const [sel, setSel] = useState<Sel>({ start: 0, end: 0 });
  /** À remettre dans le texte après un geste ; un nouvel objet à chaque fois. */
  const [wanted, setWanted] = useState<Sel | null>(null);
  const [linking, setLinking] = useState<(Sel & { label: string; href: string; editing: boolean }) | null>(null);
  const history = useRef<Run[][]>([]);
  const chosen = sel.end > sel.start;

  const apply = (runs: Run[], after: Sel, record = true) => {
    const next = normalizeRuns(runs);
    if (plainText(next).length > SIGNATURE_MAX) return;
    if (record) history.current = [...history.current.slice(-49), value];
    onChange({ body: plainText(next), runs: next });
    setSel(after);
    setWanted({ ...after });
  };
  const style = (patch: Partial<Omit<Run, "text">>) => chosen && apply(patchRange(value, sel.start, sel.end, patch), sel);
  const mark = (m: Mark) => chosen && apply(toggleMark(value, sel.start, sel.end, m), sel);
  const small = chosen && sliceRuns(value, sel.start, sel.end).every((r) => r.size === "small");
  const inLink = linkExtent(value, sel.start);
  const openLink = () => {
    const at = inLink ?? sel;
    setLinking({
      start: at.start,
      end: at.end,
      label: plainText(sliceRuns(value, at.start, at.end)),
      href: inLink?.href ?? "",
      editing: Boolean(inLink),
    });
  };

  return (
    <div className={styles.editor}>
      <div className={styles.bar} role="toolbar" aria-label="Mise en forme de la signature">
        {MARKS.map((m) => (
          <button
            key={m.mark}
            type="button"
            className="format-btn"
            data-mark={m.mark}
            disabled={!chosen}
            aria-pressed={chosen && hasMark(value, sel.start, sel.end, m.mark)}
            aria-label={m.label}
            onMouseDown={keep}
            onClick={() => mark(m.mark)}
          >
            <span aria-hidden="true">{m.short}</span>
          </button>
        ))}
        <button
          type="button"
          className="btn small"
          disabled={!chosen}
          aria-pressed={small}
          onMouseDown={keep}
          onClick={() => style({ size: small ? undefined : "small" })}
        >
          Petit
        </button>
        <button type="button" className="btn small" aria-pressed={Boolean(inLink)} onMouseDown={keep} onClick={openLink}>
          {inLink ? "Modifier le lien" : "Lien"}
        </button>
        {TEXT_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            className="format-swatch"
            disabled={!chosen}
            style={{ background: c.value }}
            aria-label={`Couleur ${c.label}`}
            onMouseDown={keep}
            onClick={() => style({ color: c.value })}
          />
        ))}
        <button
          type="button"
          className="btn small"
          disabled={!chosen}
          onMouseDown={keep}
          onClick={() => style({ b: undefined, i: undefined, u: undefined, s: undefined, size: undefined, color: undefined })}
        >
          Sans style
        </button>
      </div>
      <RichBlock
        id={`signature-${label.replace(/[^\p{L}\p{N}]+/gu, "-")}`}
        runs={value}
        label={label}
        className={styles.text!}
        selection={wanted}
        onRuns={(runs) => {
          // Trop long : le texte d'avant revient, avec le curseur à la fin.
          if (plainText(runs).length > SIGNATURE_MAX)
            return apply(value, { start: plainText(value).length, end: plainText(value).length }, false);
          onChange({ body: plainText(runs), runs });
        }}
        onSelect={(start, end) => setSel((s) => (s.start === start && s.end === end ? s : { start, end }))}
        onPasteRuns={(runs, start, end) => {
          const at = start + plainText(runs).length;
          apply(replaceRange(value, start, end, runs), { start: at, end: at });
        }}
        keys={{
          onEnter: (start, end) => apply(replaceRange(value, start, end, [{ text: "\n" }]), { start: start + 1, end: start + 1 }),
          onBackspaceAtStart: () => {},
          onDeleteAtEnd: () => {},
          onTab: () => false,
          onMark: mark,
          onUndo: (redo) => {
            const previous = redo ? undefined : history.current.pop();
            if (!previous) return false;
            const at = plainText(previous).length;
            apply(previous, { start: at, end: at }, false);
            return true;
          },
          slashKey: () => false,
        }}
        registerRef={() => {}}
      />
      {linking && (
        <LinkPanel
          initial={{ label: linking.label, href: linking.href }}
          editing={linking.editing}
          onCancel={() => setLinking(null)}
          onRemove={() => {
            apply(patchRange(value, linking.start, linking.end, { href: undefined }), { start: linking.end, end: linking.end });
            setLinking(null);
          }}
          onSubmit={(text, href) => {
            const same = text === linking.label && linking.end > linking.start;
            const end = linking.start + text.length;
            // Le même libellé garde ses styles ; un autre prend la place de l'ancien.
            apply(
              same
                ? patchRange(value, linking.start, linking.end, { href })
                : replaceRange(value, linking.start, linking.end, [{ text, href }]),
              { start: end, end },
            );
            setLinking(null);
          }}
        />
      )}
    </div>
  );
}
