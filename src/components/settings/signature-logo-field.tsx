"use client";

import { useId, useState } from "react";
import { LOGO_WIDTH, type SignatureLogo } from "@/domains/mail/compose-doc";
import { logoUrl, SignatureLogoImage } from "../mail/composer/signature-logo";
import styles from "../mail/composer/signature-editor.module.css";
import { upload } from "../use-api";

/**
 * Le logo d'une signature (Communication V7, 11.3, étape 17C). L'image choisie est redessinée ici, en PNG et au double de
 * sa plus grande taille affichée : ni l'original, ni ses métadonnées ne partent, et un SVG devient une image que tous les
 * logiciels de mail savent montrer.
 */
const MAX_BYTES = 300 * 1024;
const DRAWN_WIDTHS = [600, 400, 300];
/** Au départ, un logo carré ou haut ne doit pas écraser le texte. */
const USUAL_HEIGHT = 90;

/** `blob` : une image choisie, pas encore déposée. */
export type LogoDraft = Omit<SignatureLogo, "id" | "href"> & { id: string | null; href: string; src: string; blob: Blob | null };

export const draftOf = (logo: SignatureLogo | null): LogoDraft | null =>
  logo && { ...logo, href: logo.href ?? "", src: logoUrl(logo.id), blob: null };

/** Dépose l'image si elle est nouvelle, et rend le logo tel que la signature le garde. */
export async function storeLogo(draft: LogoDraft | null): Promise<SignatureLogo | null> {
  if (!draft) return null;
  let id = draft.id;
  if (draft.blob) {
    const body = new FormData();
    body.set("file", new File([draft.blob], "logo", { type: draft.blob.type }));
    id = (await upload<{ logo: { id: string } }>("/api/mails/logos", body)).logo.id;
  }
  return { id: id!, alt: draft.alt.trim(), width: draft.width, ...(draft.href.trim() && { href: draft.href.trim() }) };
}

async function drawn(image: HTMLImageElement, width: number, ratio: number, type: "image/png" | "image/jpeg"): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.max(1, Math.round(width / ratio));
  const context = canvas.getContext("2d")!;
  if (type === "image/jpeg") {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, type, 0.88));
}

async function prepare(file: File): Promise<{ blob: Blob; width: number }> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("vide");
    const ratio = image.naturalWidth / image.naturalHeight;
    // Un dessin vectoriel n'a pas de taille à lui : il se dessine net à la taille voulue.
    const natural = file.type === "image/svg+xml" ? DRAWN_WIDTHS[0]! : image.naturalWidth;
    const usual = Math.min(LOGO_WIDTH.usual, natural, Math.round(USUAL_HEIGHT * ratio));
    for (const type of ["image/png", "image/jpeg"] as const)
      for (const width of DRAWN_WIDTHS) {
        const blob = await drawn(image, Math.min(width, natural), ratio, type);
        if (blob && blob.size <= MAX_BYTES) return { blob, width: Math.max(LOGO_WIDTH.min, usual) };
      }
    throw new Error("lourd");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LogoField({
  label,
  value,
  logos,
  onChange,
}: {
  label: string;
  value: LogoDraft | null;
  logos: SignatureLogo[];
  onChange: (next: LogoDraft | null) => void;
}) {
  const id = useId();
  const [error, setError] = useState("");
  const others = logos.filter((l) => l.id !== value?.id);
  const choose = async (file: File | undefined) => {
    setError("");
    if (!file) return;
    try {
      const { blob, width } = await prepare(file);
      onChange({ id: null, alt: value?.alt ?? "", href: value?.href ?? "", width, src: URL.createObjectURL(blob), blob });
    } catch {
      setError("Cette image ne s'ouvre pas ici : choisis un PNG, un JPEG ou un SVG.");
    }
  };
  return (
    <div className="stack" role="group" aria-label={`Logo : ${label}`} style={{ gap: 8 }}>
      {value && <SignatureLogoImage src={value.src} logo={value} />}
      <label className="field" htmlFor={`${id}-file`}>
        <span>{value ? "Changer de logo" : "Ajouter un logo (facultatif)"}</span>
        <input
          id={`${id}-file`}
          className="input"
          type="file"
          accept="image/png,image/jpeg,image/svg+xml,image/webp"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {others.length > 0 && (
        <div className="cluster">
          <span className="tiny">Reprendre :</span>
          {others.map((l) => (
            <button key={l.id} type="button" className={styles.known} onClick={() => onChange(draftOf(l))}>
              {/* eslint-disable-next-line @next/next/no-img-element -- image privée, servie par SYLAS */}
              <img src={logoUrl(l.id)} alt="" />
              <span className="sr">Reprendre le logo « {l.alt} »</span>
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="tiny" role="alert">
          {error}
        </p>
      )}
      {value && (
        <>
          <label className="field">
            <span>Description du logo</span>
            <input
              className="input"
              value={value.alt}
              maxLength={120}
              required
              placeholder="Logo du club"
              onChange={(e) => onChange({ ...value, alt: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Largeur : {value.width} px</span>
            <input
              type="range"
              min={LOGO_WIDTH.min}
              max={LOGO_WIDTH.max}
              step={5}
              value={value.width}
              style={{ minHeight: 44 }}
              onChange={(e) => onChange({ ...value, width: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            <span>Lien au clic (facultatif)</span>
            <input
              className="input"
              type="url"
              value={value.href}
              maxLength={2000}
              placeholder="https://"
              onChange={(e) => onChange({ ...value, href: e.target.value })}
            />
          </label>
          <div className="cluster">
            <button type="button" className="btn small" onClick={() => onChange(null)}>
              Retirer le logo<span className="sr"> : {label}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
