import type { SignatureLogo } from "@/domains/mail/compose-doc";
import styles from "./signature-editor.module.css";

/** Le logo d'une signature (V7 11.3, étape 17C), servi par SYLAS à Alex seul ; dans le mail, l'image est à l'intérieur. */
export const logoUrl = (id: string) => `/api/mails/logos/${id}`;

/** Sur le papier du mail, clair même en thème sombre : comme chez la plupart des destinataires. */
export function SignatureLogoImage({ src, logo }: { src: string; logo: Pick<SignatureLogo, "alt" | "width"> }) {
  return (
    <div className={styles.logo}>
      {/* eslint-disable-next-line @next/next/no-img-element -- image privée, servie par SYLAS */}
      <img src={src} alt={logo.alt} style={{ width: logo.width }} />
    </div>
  );
}
