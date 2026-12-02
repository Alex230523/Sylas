/**
 * Erreurs applicatives de SYLAS.
 *
 * Le cœur lève des `AppError` avec un code stable ; la couche HTTP
 * (src/server/http.ts) les traduit en réponses JSON sans jamais exposer de
 * détail interne. Un code est une chaîne en MAJUSCULES, lisible dans les
 * journaux et testable, plutôt qu'un message qui changerait avec la langue.
 */
export const ERROR_STATUS = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  SECURITY_SETUP_REQUIRED: 403,
  RECENT_AUTH_REQUIRED: 403,
  INVALID_ORIGIN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVALID_INPUT: 400,
  TOO_LARGE: 413,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message?: string) {
    super(message ?? code);
    this.name = "AppError";
    this.code = code;
    this.status = ERROR_STATUS[code];
  }
}

/** Erreur de configuration (variable d'environnement absente ou invalide). */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}
