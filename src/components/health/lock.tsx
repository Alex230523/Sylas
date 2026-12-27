import Link from "@/components/link";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";

/**
 * Zone santé fermée (ADR 0024) : une connexion de moins de 30 minutes est
 * demandée avant d'afficher quoi que ce soit. Même écran pour toutes les
 * pages de la Santé ; les prises du jour restent ouvertes, sans les noms.
 */
export function HealthLocked({ title, what }: { title: string; what: string }) {
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">{title}</h1>
        <p className="page-intro">
          Zone protégée : {what} ne s&apos;affiche qu&apos;après une confirmation de moins de 30 minutes. Tout y est chiffré dans la base.
        </p>
      </div>
      <section className="panel" aria-labelledby="zone-protegee">
        <h2 id="zone-protegee" className="lbl">
          <span>Reconfirmer ton identité</span>
        </h2>
        <ReconfirmIdentity />
        <p className="tiny muted" style={{ marginTop: 12 }}>
          Sans reconfirmer : <Link href="/sante/prises">confirmer les prises du jour</Link> (sans les noms) ou ouvrir la{" "}
          <Link href="/courses">liste de courses</Link>.
        </p>
      </section>
    </div>
  );
}
