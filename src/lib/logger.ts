import type { LogLevel } from "./env";

/**
 * Journal technique (logs) en JSON, une ligne par message, sur la sortie
 * standard : `docker compose logs` les affiche et Uptime Kuma ou un outil de
 * centralisation peut les lire tels quels. Ce n'est PAS le journal d'audit
 * (table audit_log) ni le journal d'événements (table events) : ces deux-là
 * sont des données de SYLAS, consultables dans l'application.
 *
 * Les clés qui ressemblent à un secret sont masquées avant écriture : un
 * jeton ne doit jamais finir dans des logs copiés-collés dans un ticket.
 */
export type LogContext = Record<string, unknown>;

export type Logger = {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
  child(context: LogContext): Logger;
};

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY = /secret|password|passwd|token|authorization|cookie|api[-_]?key|private|credential/i;

/** Copie de `value` où les champs sensibles sont remplacés par « [masqué] ». */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[profondeur max]";
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = SECRET_KEY.test(key) ? "[masqué]" : redact(inner, depth + 1);
    }
    return out;
  }
  return value;
}

export function createLogger(
  level: LogLevel = "info",
  base: LogContext = {},
  write: (line: string, level: LogLevel) => void = defaultWrite,
): Logger {
  const emit = (lvl: LogLevel, message: string, context?: LogContext) => {
    if (ORDER[lvl] < ORDER[level]) return;
    const entry = { t: new Date().toISOString(), level: lvl, msg: message, ...(redact({ ...base, ...context }) as LogContext) };
    write(JSON.stringify(entry), lvl);
  };
  return {
    debug: (m, c) => emit("debug", m, c),
    info: (m, c) => emit("info", m, c),
    warn: (m, c) => emit("warn", m, c),
    error: (m, c) => emit("error", m, c),
    child: (context) => createLogger(level, { ...base, ...context }, write),
  };
}

function defaultWrite(line: string, level: LogLevel) {
  if (level === "error" || level === "warn") process.stderr.write(line + "\n");
  else process.stdout.write(line + "\n");
}
