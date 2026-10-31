import { Orb } from "@/components/hud";

/** Mise en page des pages d'accès (connexion, installation) : l'orbe et un panneau centré. */
export default function AccessLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="access">
      <div className="panel">
        <Orb small />
        <h1>SYLAS</h1>
        <p className="subtitle">Système personnel · accès privé</p>
        {children}
      </div>
    </main>
  );
}
