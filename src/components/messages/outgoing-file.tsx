"use client";

import { useRef, useState } from "react";
import { api, ApiError, upload } from "@/components/use-api";
import styles from "./inbox.module.css";

/**
 * La photo ou le fichier joint à une réponse (Communication V7, MSG9, 18B). « Photo » la redessine dans le navigateur :
 * la position et les données de l'appareil n'y sont plus, et elle est réduite. « Fichier » part tel quel. Une pièce par
 * message ; choisir ne l'envoie pas, elle attend dans le brouillon de cette conversation.
 */
export type OutFile = { id: string; name: string; mime: string | null; size: number; cleaned: boolean };

const MAX = 20 * 1024 * 1024;
const PHOTO_SIDE = 2560;

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} Ko`
    : `${(bytes / 1024 / 1024).toLocaleString("fr-BE", { maximumFractionDigits: 1 })} Mo`;

async function redraw(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, PHOTO_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d")!;
    // Le JPEG n'a pas de transparence : sans ce fond, elle deviendrait noire.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88));
    if (!blob) throw new Error("vide");
    return new File([blob], `${file.name.replace(/\.[^.]*$/, "") || "photo"}.jpg`, { type: "image/jpeg" });
  } catch {
    throw new Error("Cette image ne s'ouvre pas ici : joins-la avec « Fichier », elle partira telle quelle.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function FileButtons({
  conversationKey,
  disabled,
  onBusy,
  onFile,
  onError,
}: {
  conversationKey: string;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onFile: (file: OutFile) => void;
  onError: (message: string) => void;
}) {
  const photo = useRef<HTMLInputElement | null>(null);
  const any = useRef<HTMLInputElement | null>(null);

  const choose = async (input: HTMLInputElement, clean: boolean) => {
    const chosen = input.files?.[0];
    // Vidé tout de suite : rechoisir le même fichier doit marcher.
    input.value = "";
    if (!chosen) return;
    onError("");
    onBusy(true);
    try {
      const file = clean ? await redraw(chosen) : chosen;
      if (!file.size) throw new Error("Ce fichier est vide.");
      if (file.size > MAX) throw new Error("Ce fichier dépasse 20 Mo : envoie-le depuis l'application.");
      const form = new FormData();
      form.set("conversation", conversationKey);
      if (clean) form.set("cleaned", "1");
      form.set("file", file);
      onFile((await upload<{ file: OutFile }>("/api/messages/reponse/fichier", form)).file);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Fichier non joint.");
    } finally {
      onBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn small" disabled={disabled} onClick={() => photo.current?.click()}>
        Photo
      </button>
      <button type="button" className="btn small" disabled={disabled} onClick={() => any.current?.click()}>
        Fichier
      </button>
      <input
        ref={photo}
        type="file"
        accept="image/*"
        hidden
        aria-label="Photo à joindre"
        onChange={(e) => void choose(e.currentTarget, true)}
      />
      <input ref={any} type="file" hidden aria-label="Fichier à joindre" onChange={(e) => void choose(e.currentTarget, false)} />
    </>
  );
}

export function FileCard({
  file,
  disabled,
  onRemoved,
  onError,
}: {
  file: OutFile;
  disabled: boolean;
  onRemoved: () => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const image = /^image\/(jpeg|png|gif|webp)$/.test(file.mime ?? "");
  return (
    <div className={styles.outFile} role="group" aria-label={`Fichier joint : ${file.name}`}>
      {/* Servie par SYLAS, à la session d'Alex : l'optimiseur d'images n'y a pas accès. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image && <img src={`/api/messages/reponse/fichier/${file.id}`} alt="" width={56} height={56} />}
      <span className={styles.outFileText}>
        <strong>{file.name}</strong>
        <span className="tiny soft">
          {fileSize(file.size)} ·{" "}
          {file.cleaned
            ? "sans la position ni les données de l'appareil"
            : file.mime?.startsWith("image/") || file.mime?.startsWith("video/")
              ? "envoyé tel quel, avec sa position s'il en a une"
              : "envoyé tel quel"}
        </span>
      </span>
      <button
        type="button"
        className="btn small"
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api("/api/messages/reponse/fichier/retirer", { body: { id: file.id } });
            onRemoved();
          } catch (e) {
            onError(e instanceof ApiError ? e.message : "Fichier non retiré.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Retirer<span className="sr"> le fichier {file.name}</span>
      </button>
    </div>
  );
}
