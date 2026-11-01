import type { z } from "zod";
import type { Pool, PoolClient } from "../lib/db";
import type { Keyring } from "../lib/crypto/field-encryption";
import type { Logger } from "../lib/logger";
import type { Item, ItemInput } from "../lib/items/items";

/**
 * Contrat commun de tous les connecteurs (ADR 0006).
 *
 * Un connecteur sait faire UNE chose : aller chercher les nouveautés d'une
 * source (iCloud, Outlook, Gmail, Strava…) et les ranger en éléments SYLAS.
 * Le runner (runner.ts) s'occupe de tout le reste : déchiffrer ses secrets,
 * ouvrir la transaction, enregistrer la synchronisation, mettre à jour l'état
 * affiché dans le centre des connecteurs, émettre les événements, alerter en
 * cas de pannes répétées.
 *
 * Règles pour écrire un connecteur (src/connectors/README.md) :
 * - lecture seule par défaut ; un connecteur qui écrit vers la source (agenda
 *   iCloud, lot 1) le fait dans `push`, uniquement pour des changements
 *   faits par Alex dans SYLAS, avec contrôle de version (ADR 0014) ;
 * - idempotent : rejouer une synchronisation ne crée aucun doublon
 *   (ctx.upsertItem repère les éléments par identifiant externe) ;
 * - ne jamais journaliser un secret ni le contenu complet d'un mail.
 */
export type SyncContext<Config, Secrets> = {
  connectorId: string;
  config: Config;
  secrets: Secrets;
  /** Position laissée par la synchronisation précédente (null la première fois). */
  cursor: string | null;
  /** Contexte par défaut des éléments importés (ex. tigerstorm pour le Gmail du club). */
  contextId: string | null;
  client: PoolClient;
  logger: Logger;
  signal: AbortSignal;
  /** Trousseau : pour lire une application OAuth (oauth_apps) chiffrée. */
  keyring: Keyring;
  /**
   * Enregistre de nouveaux secrets TOUT DE SUITE, hors de la transaction de la
   * synchronisation (jeton OAuth renouvelé : il ne doit pas se perdre si la
   * synchronisation échoue ensuite).
   */
  saveSecrets(secrets: Secrets): Promise<void>;
  /** Crée ou met à jour un élément repéré par son identifiant dans la source. */
  upsertItem(input: Omit<ItemInput, "source" | "externalId"> & { externalId: string }): Promise<Item>;
};

export type SyncResult = {
  /** Nouvelle position à mémoriser pour la prochaine synchronisation. */
  cursor?: string | null;
  /** Fin du consentement ou du jeton, si la source la communique. */
  consentExpiresAt?: Date | null;
  /**
   * Éléments créés ou modifiés SANS passer par `upsertItem` (un module qui
   * range lui-même ses données, comme l'agenda) : ajoutés au suivi de la synchronisation.
   */
  counts?: { created?: number; updated?: number };
  /**
   * Il reste du travail (premier import d'une boîte mail, par tranches) : le
   * worker relance la synchronisation à la minute suivante au lieu d'attendre l'intervalle.
   */
  continueSoon?: boolean;
};

/** Contexte de l'ENVOI des changements locaux vers la source (connecteurs à double sens). */
export type PushContext<Config, Secrets> = {
  connectorId: string;
  config: Config;
  secrets: Secrets;
  /** Le pool, pas une transaction : chaque changement envoyé est validé dans sa propre transaction. */
  pool: Pool;
  logger: Logger;
  signal: AbortSignal;
  keyring: Keyring;
  saveSecrets(secrets: Secrets): Promise<void>;
};

export type ConnectorDefinition<Config = unknown, Secrets = unknown> = {
  /** Identifiant du type (icloud-caldav, outlook-graph…), colonne connectors.kind. */
  kind: string;
  /** Module qui l'utilise (registre des modules) : module coupé = connecteur à l'arrêt. */
  module?: string;
  label: string;
  description: string;
  /** Réglages non secrets, validés à l'enregistrement. */
  configSchema: z.ZodType<Config>;
  /** Secrets (mots de passe d'application, jetons), chiffrés en base. */
  secretsSchema: z.ZodType<Secrets>;
  defaultIntervalMinutes: number;
  sync(context: SyncContext<Config, Secrets>): Promise<SyncResult>;
  /**
   * Facultatif : envoie à la source les changements faits dans SYLAS (boîte
   * d'envoi). Appelé souvent par le worker ; doit revenir vite s'il n'y a rien à envoyer.
   */
  push?(context: PushContext<Config, Secrets>): Promise<{ pushed: number; conflicts: number }>;
};

/** Erreur à lever quand la source refuse l'accès : le connecteur passe « à réautoriser ». */
export class ConnectorAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConnectorAuthError";
  }
}
