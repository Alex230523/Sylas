"use client";

/**
 * Appel des routes API de SYLAS depuis le navigateur, avec des messages
 * d'erreur en français. Les routes répondent toujours { error: CODE } en cas
 * d'échec, avec parfois un `message` précis écrit par le cœur (src/server/http.ts) :
 * il passe alors devant le message générique du code.
 */
const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Session expirée : reconnecte-toi.",
  SECURITY_SETUP_REQUIRED: "Termine d'abord la configuration de la sécurité (passkey et TOTP).",
  RECENT_AUTH_REQUIRED: "Pour cette action, reconfirme ton identité (connexion de moins de 30 minutes).",
  INVALID_ORIGIN: "Requête refusée (origine inattendue).",
  INVALID_INPUT: "Saisie invalide.",
  NOT_FOUND: "Introuvable.",
  CONFLICT: "Déjà existant ou impossible dans l'état actuel.",
  FORBIDDEN: "Action refusée.",
  TOO_LARGE: "Contenu trop volumineux.",
  RATE_LIMITED: "Trop de demandes d'un coup : réessaie dans une minute.",
  UNAVAILABLE: "Service momentanément indisponible.",
};

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** « jeton incorrect » → « Jeton incorrect. » */
function sentence(text: string): string {
  const trimmed = text.trim();
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?…]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

const NETWORK_MESSAGE = "SYLAS ne répond pas : vérifie ta connexion (Tailscale), puis réessaie.";

/**
 * Toujours une raison lisible : une réponse sans JSON (page d'erreur d'un
 * relais, page de connexion) ou un JSON inattendu ne passe plus pour un
 * succès vide — c'est ce qui laissait des boutons « sans effet ».
 */
async function parse<T>(response: Response): Promise<T> {
  const text = await response.text().catch(() => "");
  let data: { error?: string; message?: string } | undefined;
  try {
    data = text ? (JSON.parse(text) as typeof data) : {};
  } catch {
    data = undefined;
  }
  if (!response.ok) {
    if (!data)
      throw new ApiError("UNAVAILABLE", `Le serveur a répondu une erreur (HTTP ${response.status}) : réessaie, ou recharge la page.`);
    const code = data.error ?? "UNAVAILABLE";
    throw new ApiError(code, data.message ? sentence(data.message) : (MESSAGES[code] ?? `L'opération a échoué (HTTP ${response.status}).`));
  }
  if (!data) throw new ApiError("BAD_RESPONSE", "Réponse inattendue du serveur : recharge la page, puis réessaie.");
  return data as T;
}

const KEEPALIVE_MAX = 8_000;

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, { ...init, credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiError("NETWORK", NETWORK_MESSAGE);
  }
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? "GET" : "POST");
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  const response = await send(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body,
    // Une écriture survit à la fermeture de la page. Depuis que l'écran montre le résultat au clic (audit de
    // vitesse du 25/12/2026), on peut partir avant la réponse : sans cela, l'écriture était abandonnée en route.
    // Réservé aux petits corps : le navigateur plafonne ces envois à 64 Ko en tout.
    keepalive: method !== "GET" && (body?.length ?? 0) <= KEEPALIVE_MAX,
  });
  return parse<T>(response);
}

/** Envoi d'un fichier (formulaire « multipart ») : le navigateur pose lui-même l'en-tête Content-Type. */
export async function upload<T = unknown>(path: string, form: FormData): Promise<T> {
  return parse<T>(await send(path, { method: "POST", body: form }));
}
