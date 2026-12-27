"use client";

/**
 * Dernier filet : une erreur dans la mise en page racine elle-même. Next.js remplace alors tout le document,
 * sans la feuille de style de SYLAS : cette page porte donc ses quelques styles, clairs ou sombres selon l'appareil.
 */
const STYLE = `
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; box-sizing: border-box;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: #f6f7f9; color: #111827; }
  main { width: min(440px, 100%); }
  h1 { font-size: 22px; margin: 0 0 8px; }
  p { font-size: 15px; line-height: 1.5; margin: 0 0 16px; color: #374151; }
  .ref { font-size: 12px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
  button, a { min-height: 44px; padding: 8px 16px; border-radius: 999px; font: inherit; font-size: 14px; font-weight: 600;
    display: inline-flex; align-items: center; box-sizing: border-box; cursor: pointer; text-decoration: none; }
  button { background: #1d4ed8; color: #fff; border: 1px solid #1d4ed8; }
  a { background: transparent; color: inherit; border: 1px solid #6b7280; }
  button:focus-visible, a:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; }
  @media (prefers-color-scheme: dark) {
    body { background: #121418; color: #f3f4f6; }
    p { color: #d1d5db; }
    a { border-color: #9ca3af; }
    button:focus-visible, a:focus-visible { outline-color: #93c5fd; }
  }
`;

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    typeof error === "object" && error !== null && "digest" in error && typeof error.digest === "string" ? error.digest.slice(0, 40) : null;
  return (
    <html lang="fr">
      <head>
        <title>Erreur · SYLAS</title>
        <meta name="robots" content="noindex" />
        <style>{STYLE}</style>
      </head>
      <body>
        <main id="main" role="alert">
          <h1>SYLAS n&apos;a pas pu s&apos;afficher</h1>
          <p>Une erreur est survenue avant même le menu. Ce qui était déjà enregistré n&apos;est pas touché.</p>
          <div className="actions">
            <button type="button" onClick={() => retry()}>
              Réessayer
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">Recharger SYLAS</a>
          </div>
          {digest && <p className="ref">Référence de l&apos;erreur dans le journal du serveur : {digest}</p>}
        </main>
      </body>
    </html>
  );
}
