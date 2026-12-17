import { formatAgo } from "./format";

/**
 * « il y a 3 min » dans un composant client : le serveur et le navigateur ne
 * le calculent pas à la même seconde, et le texte peut changer entre les deux
 * (« à l'instant » → « il y a 1 min »). Sans `suppressHydrationWarning`, React
 * signale une erreur d'hydratation et redessine tout l'écran ; ici, seul ce
 * texte est rafraîchi.
 */
export function Ago({ date }: { date: Date | string | null | undefined }) {
  return (
    <time suppressHydrationWarning dateTime={date ? new Date(date).toISOString() : undefined}>
      {formatAgo(date)}
    </time>
  );
}
