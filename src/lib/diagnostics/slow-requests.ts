/**
 * Journal des pages lentes (26/12/2026) : ce que le serveur a mis du temps à
 * rendre, pour savoir où chercher quand SYLAS « rame ». Fonctions pures et
 * mémoire seulement : rien n'est écrit en base, tout repart de zéro au
 * redémarrage.
 *
 * Aucun contenu : une adresse sans ses paramètres ni ses identifiants, des
 * durées et des comptes. Ni titre, ni texte de recherche, ni valeur.
 */
export type RequestKind = "page" | "navigation" | "prechargement" | "api";

export type SlowRequest = {
  at: number;
  method: string;
  /** Adresse sans paramètres ; les identifiants sont remplacés par « … ». */
  path: string;
  kind: RequestKind;
  status: number;
  /** Du premier octet reçu au dernier octet envoyé. */
  ms: number;
  /** Requêtes SQL faites pour cette réponse, et leur durée cumulée. */
  queries: number;
  dbMs: number;
  /** Temps passé à attendre une connexion libre (toutes prises : la base est le goulot). */
  poolWaitMs: number;
  /** Plus long blocage du serveur pendant cette réponse (un calcul qui retient tout le reste). */
  stallMs: number;
  /** Réponses déjà en cours quand celle-ci est arrivée. */
  concurrent: number;
};

export const SLOW_MS = 1000;
export const KEPT = 150;

const ID_SEGMENT = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+|[A-Za-z0-9_-]{20,})$/;

/** L'adresse gardée : sans paramètres (une recherche peut y être écrite), sans identifiant, bornée. */
export function journalPath(url: string): string {
  const pathname = (url.split("?")[0] ?? "/").split("#")[0] || "/";
  return (
    pathname
      .split("/")
      .map((segment) => (ID_SEGMENT.test(segment) ? "…" : segment))
      .join("/")
      .slice(0, 120) || "/"
  );
}

/** Fichiers statiques et vérifications de vie : jamais mesurés. */
export function isMeasured(url: string): boolean {
  const path = url.split("?")[0] ?? "";
  return !(
    path.startsWith("/_next/") ||
    path.startsWith("/carte/") ||
    path === "/favicon.ico" ||
    path === "/sw.js" ||
    path === "/manifest.webmanifest" ||
    path === "/api/health" ||
    /\.(?:png|jpg|jpeg|svg|webp|ico|woff2?|css|js|map|txt)$/.test(path)
  );
}

export function requestKind(url: string, headers: Record<string, string | string[] | undefined>): RequestKind {
  if ((url.split("?")[0] ?? "").startsWith("/api/")) return "api";
  if (headers["next-router-prefetch"] !== undefined) return "prechargement";
  if (headers["rsc"] !== undefined) return "navigation";
  return "page";
}

export const KIND_LABELS: Record<RequestKind, string> = {
  page: "Page (chargement complet)",
  navigation: "Page (clic)",
  prechargement: "Préchargement",
  api: "Action ou donnée",
};

export type SlowJournal = {
  startedAt: number;
  /** Réponses mesurées depuis le démarrage, et combien ont dépassé le seuil. */
  served: number;
  slow: number;
  /** Les plus récentes d'abord, `KEPT` au plus. */
  entries: SlowRequest[];
};

export function emptyJournal(now: number): SlowJournal {
  return { startedAt: now, served: 0, slow: 0, entries: [] };
}

/** Compte une réponse ; la garde si elle est lente. Modifie le journal donné. */
export function record(journal: SlowJournal, entry: SlowRequest, slowMs = SLOW_MS): void {
  journal.served++;
  if (entry.ms < slowMs) return;
  journal.slow++;
  journal.entries.unshift(entry);
  if (journal.entries.length > KEPT) journal.entries.length = KEPT;
}

/**
 * Où chercher, d'après les chiffres d'une réponse lente. Une piste, pas un
 * verdict : l'ordre va du plus net au moins net.
 */
export function likelyCause(entry: SlowRequest): string {
  if (entry.poolWaitMs >= entry.ms * 0.3 && entry.poolWaitMs >= 200) return "attente d'une connexion à la base (toutes occupées)";
  if (entry.stallMs >= entry.ms * 0.4 && entry.stallMs >= 300) return "serveur bloqué par un calcul (le sien ou celui d'une autre page)";
  if (entry.dbMs >= entry.ms * 0.6) return entry.queries > 60 ? "beaucoup de requêtes à la base" : "requêtes lentes à la base";
  if (entry.concurrent >= 8) return "beaucoup de réponses en même temps";
  return "hors de la base : rendu de la page ou service extérieur";
}
