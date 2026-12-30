import { qrMatrix, qrPath } from "@/lib/qr";

/** Le QR code d'un consommable : l'adresse de sa page « J'en entame un », à coller sur l'étagère ou la boîte. */
export function ConsumableQr({ url, name }: { url: string; name: string }) {
  const matrix = qrMatrix(url);
  if (!matrix) return null;
  const { d, size } = qrPath(matrix);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`QR code de ${name}`} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
