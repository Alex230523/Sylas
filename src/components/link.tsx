import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Le lien de SYLAS : celui de Next, sans préchargement.
 *
 * Par défaut, Next précharge chaque lien visible. Ici toutes les pages sont privées et calculées à la demande :
 * ces préchargements ne ramènent rien d'utile (850 octets, la page est redemandée en entier au clic), mais ils
 * coûtent une requête au serveur par lien. Mesuré le 27/12/2026 : 33 à 50 requêtes à chaque page affichée et après
 * chaque bouton, 0,4 à 0,7 s de travail du serveur à chaque fois, qui passent devant le clic suivant. C'est ce qui
 * faisait « ramer » SYLAS après quelques onglets, surtout sur les pages pleines de liens (Mails, Aujourd'hui).
 *
 * Tout lien interne passe par ce fichier (ESLint refuse `next/link` ailleurs). `prefetch` reste réglable pour un
 * cas précis qui le justifierait.
 */
export default function Link({ prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}
