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
  RECENT_AUTH_REQUIRED: "Pour cette action, reconfirme ton identité (connexion de moins de 10 minutes).",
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

async function parse<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!response.ok) {
    const code = data.error ?? "UNAVAILABLE";
    throw new ApiError(code, data.message ? sentence(data.message) : (MESSAGES[code] ?? "L'opération a échoué."));
  }
  return data as T;
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(path, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: "same-origin",
    cache: "no-store",
  });
  return parse<T>(response);
}

/** Envoi d'un fichier (formulaire « multipart ») : le navigateur pose lui-même l'en-tête Content-Type. */
export async function upload<T = unknown>(path: string, form: FormData): Promise<T> {
  return parse<T>(await fetch(path, { method: "POST", body: form, credentials: "same-origin", cache: "no-store" }));
}
