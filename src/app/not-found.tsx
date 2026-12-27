import Link from "@/components/link";
import { Orb } from "@/components/hud";

export default function NotFound() {
  return (
    <main id="main" className="access">
      <div className="panel">
        <Orb small />
        <h1>404</h1>
        <p className="subtitle">Introuvable</p>
        <p className="soft" style={{ textAlign: "center", marginBottom: 16 }}>
          Cette page ou cet élément n&apos;existe pas (ou plus).
        </p>
        <Link className="btn" href="/" style={{ width: "100%" }}>
          Retour au cockpit
        </Link>
      </div>
    </main>
  );
}
