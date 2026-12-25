"use client";

import { Feedback, useAction } from "../use-action";

/**
 * La carte en image (atlas, lot 13) : le SVG se télécharge par un simple
 * lien ; le PNG est fabriqué ici, dans le navigateur, à partir du même SVG
 * (deux fois sa taille, pour un écran ou une impression). Rien ne part
 * ailleurs : le SVG vient de SYLAS, l'image est dessinée sur place.
 */
const SCALE = 2;

async function svgToPng(href: string): Promise<{ blob: Blob; name: string }> {
  const response = await fetch(href, { credentials: "same-origin" });
  if (!response.ok) throw new Error("La carte n'a pas pu être préparée.");
  const name = /filename="([^"]+)\.svg"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "sylas-voyages-carte";
  const url = URL.createObjectURL(new Blob([await response.text()], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Le navigateur n'a pas pu dessiner la carte."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth * SCALE;
    canvas.height = image.naturalHeight * SCALE;
    const context = canvas.getContext("2d");
    if (!context || !canvas.width) throw new Error("Le navigateur n'a pas pu dessiner la carte.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Le navigateur n'a pas pu fabriquer l'image.");
    return { blob, name: `${name}.png` };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function MapImageLinks({ href, label }: { href: string; label: string }) {
  const action = useAction();
  const png = () =>
    action.run(async () => {
      const { blob, name } = await svgToPng(href);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      // Laisser au navigateur le temps de prendre le fichier avant de libérer l'adresse.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }, "Image PNG prête : regarde tes téléchargements.");

  return (
    <span className="stack" style={{ gap: 4 }}>
      <span className="row" style={{ justifyContent: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <a href={href}>
          SVG<span className="sr"> {label}</span>
        </a>
        <button type="button" className="btn small" disabled={action.busy} onClick={() => void png()}>
          PNG<span className="sr"> {label}</span>
        </button>
      </span>
      <Feedback error={action.error} notice={action.notice} code={action.errorCode} />
    </span>
  );
}
