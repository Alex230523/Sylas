import type { Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { isObservationKind, type ObservationKind } from "./catalog";
import { HEALTH_CONTEXT, open } from "./secure";

/**
 * La source qui fait foi (ADR 0065) : quand deux provenances donnent la même
 * mesure le même jour, celle qu'Alex a désignée sur la fiche de l'appareil
 * compte seule pour la valeur du jour. Les autres observations restent gardées
 * et visibles à leur heure ; rien n'est effacé, rien n'est fusionné.
 *
 * Ce module ne dépend ni des fiches (`devices.ts`) ni des observations
 * (`observations.ts`) : les deux s'appuient sur lui.
 */
export type Authority = ReadonlyMap<ObservationKind, string>;

export const NO_AUTHORITY: Authority = new Map();

/** Sorte → nom de la provenance qui fait foi, lu dans les fiches d'appareil (chiffrées). */
export async function readAuthority(db: Queryable, keyring: Keyring): Promise<Authority> {
  const rows = (await db.query<{ id: string; data_encrypted: string }>(`SELECT id, data_encrypted FROM health_devices ORDER BY created_at`))
    .rows;
  const authority = new Map<ObservationKind, string>();
  for (const row of rows) {
    const data = JSON.parse(open(keyring, row.data_encrypted, HEALTH_CONTEXT.device(row.id))!) as {
      origin?: string | null;
      authoritativeFor?: unknown;
    };
    if (!data.origin || !Array.isArray(data.authoritativeFor)) continue;
    for (const kind of data.authoritativeFor) {
      // Une seule fiche par sorte (vérifié à l'enregistrement) ; au cas où, la plus ancienne garde la main.
      if (typeof kind === "string" && isObservationKind(kind) && !authority.has(kind)) authority.set(kind, data.origin);
    }
  }
  return authority;
}

type Sourced = { kind: ObservationKind; day: string; segment: string; source: string; origin: string | null };

/** Vient-elle de la provenance qui fait foi pour sa sorte ? Une saisie à la main n'est jamais « un appareil ». */
export function isAuthoritative(observation: Pick<Sourced, "kind" | "source" | "origin">, authority: Authority): boolean {
  const origin = authority.get(observation.kind);
  return origin !== undefined && observation.source !== "manual" && observation.origin === origin;
}

/**
 * Les observations qui comptent pour la valeur du jour : pour une sorte, un
 * jour et un membre donnés, celles de la provenance qui fait foi s'il y en a ;
 * sinon toutes (un jour où l'appareil désigné n'a rien envoyé n'est pas vidé).
 * Fonction pure ; l'ordre est gardé.
 */
export function preferAuthority<T extends Sourced>(observations: readonly T[], authority: Authority): T[] {
  if (!authority.size) return [...observations];
  const ruled = new Set<string>();
  for (const o of observations) if (isAuthoritative(o, authority)) ruled.add(`${o.kind}|${o.day}|${o.segment}`);
  return observations.filter((o) => !ruled.has(`${o.kind}|${o.day}|${o.segment}`) || isAuthoritative(o, authority));
}
