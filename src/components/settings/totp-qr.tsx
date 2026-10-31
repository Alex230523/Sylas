import { qrMatrix, qrPath } from "@/lib/qr";

/** QR code du secret TOTP, à scanner avec l'application d'authentification de l'iPhone. */
export function TotpQr({ uri }: { uri: string }) {
  const matrix = qrMatrix(uri);
  if (!matrix) return null;
  const { d, size } = qrPath(matrix);
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code du second facteur à scanner"
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
