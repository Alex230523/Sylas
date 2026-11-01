import type { z } from "zod";
import type { PoolClient } from "../lib/db";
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
 * - lecture seule par défaut ; toute écriture vers la source attendra une
 *   action validée par Alex (lots suivants) ;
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
  /** Crée ou met à jour un élément repéré par son identifiant dans la source. */
  upsertItem(input: Omit<ItemInput, "source" | "externalId"> & { externalId: string }): Promise<Item>;
};

export type SyncResult = {
  /** Nouvelle position à mémoriser pour la prochaine synchronisation. */
  cursor?: string | null;
  /** Fin du consentement ou du jeton, si la source la communique. */
  consentExpiresAt?: Date | null;
};

export type ConnectorDefinition<Config = unknown, Secrets = unknown> = {
  /** Identifiant du type (icloud-caldav, outlook-graph…), colonne connectors.kind. */
  kind: string;
  label: string;
  description: string;
  /** Réglages non secrets, validés à l'enregistrement. */
  configSchema: z.ZodType<Config>;
  /** Secrets (mots de passe d'application, jetons), chiffrés en base. */
  secretsSchema: z.ZodType<Secrets>;
  defaultIntervalMinutes: number;
  sync(context: SyncContext<Config, Secrets>): Promise<SyncResult>;
};

/** Erreur à lever quand la source refuse l'accès : le connecteur passe « à réautoriser ». */
export class ConnectorAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConnectorAuthError";
  }
}
