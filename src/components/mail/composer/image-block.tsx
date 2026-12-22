"use client";

import { IMAGE_WIDTH, type ImageBlock } from "@/domains/mail/compose-doc";

/**
 * Une image dans le texte (11.2, capacité 8) : on la sélectionne, puis on règle son texte alternatif, sa largeur (la
 * hauteur suit : redimensionnement proportionnel) et son alignement. L'image vient du brouillon lui-même (pièce
 * « inline »), jamais d'une adresse publique ; dans le mail envoyé, elle s'adapte à la largeur d'un téléphone.
 */
export function ImageBlockView({
  block,
  index,
  src,
  selected,
  registerRef,
  onSelect,
  onType,
  onCommit,
  onRemove,
}: {
  block: ImageBlock;
  index: number;
  src: string;
  selected: boolean;
  registerRef: (el: HTMLElement | null) => void;
  onSelect: () => void;
  /** Saisie du texte alternatif, glissement de la largeur : pas une « manipulation » à défaire une par une. */
  onType: (block: ImageBlock) => void;
  onCommit: (block: ImageBlock, message: string) => void;
  onRemove: () => void;
}) {
  const name = `Image ${index + 1}`;
  return (
    <div className="block-body" data-align={block.align}>
      <button
        ref={registerRef}
        type="button"
        className="block-image"
        aria-pressed={selected}
        aria-label={`${name} : ${block.alt.trim() || "sans texte alternatif"}`}
        onClick={onSelect}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- image privée du brouillon, servie par SYLAS */}
        <img src={src} alt="" style={{ width: block.width }} />
      </button>
      {selected && (
        <div className="block-tools image-tools" role="group" aria-label={`Réglages de l'${name.toLowerCase()}`}>
          <label className="field">
            <span>Texte alternatif</span>
            <input
              className="input"
              value={block.alt}
              maxLength={300}
              placeholder="Ce que montre l'image, en une phrase"
              onChange={(e) => onType({ ...block, alt: e.target.value })}
            />
          </label>
          <label className="field image-width">
            <span>Largeur : {block.width} px</span>
            <input
              type="range"
              min={IMAGE_WIDTH.min}
              max={IMAGE_WIDTH.max}
              step={10}
              value={block.width}
              onChange={(e) => onType({ ...block, width: Number(e.target.value) })}
            />
          </label>
          <div className="cluster" role="group" aria-label="Alignement de l'image">
            {(
              [
                ["left", "À gauche"],
                ["center", "Centrée"],
                ["right", "À droite"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="btn small"
                aria-pressed={block.align === value}
                onClick={() => onCommit({ ...block, align: value }, "Alignement de l'image changé.")}
              >
                {label}
              </button>
            ))}
            <button type="button" className="btn small danger" onClick={onRemove}>
              Retirer l&apos;image
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
