import Link from "@/components/link";
import styles from "./map.module.css";

/**
 * « Ma carte » : les deux vues du même carnet. Liens : qui est proche de toi et qui connaît qui. Lieux : où vivent et
 * travaillent tes contacts. Une seule entrée, deux onglets.
 */
const VIEWS = [
  { id: "liens", label: "Liens", href: "/contacts/reseau" },
  { id: "lieux", label: "Lieux", href: "/contacts/carte" },
] as const;

export function MapHeader({ current, children }: { current: (typeof VIEWS)[number]["id"]; children: React.ReactNode }) {
  return (
    <div className={styles.header}>
      <div className={styles.title}>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / carte
        </p>
        <h1 className="page-title">Ma carte</h1>
        <p className="page-intro">{children}</p>
      </div>
      <nav className={styles.views} aria-label="Vue de la carte">
        {VIEWS.map((v) => (
          <Link key={v.id} href={v.href} aria-current={current === v.id ? "page" : undefined}>
            {v.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
