import type { Queryable } from "../../lib/db";
import { isLocalDate } from "../../lib/time";
import { BUCKET_STATUS, bucketTags, type BucketStatus } from "./bucket-format";

/**
 * L'espace « Bucket list » des proches (lot 16, suite du 16 décembre) : ce
 * qu'Alex rêve de vivre, en lecture seule. La lecture passe par
 * `sylas_shared_bucket()` (migration 0042), sous le rôle des proches : la
 * fonction choisit les lignes et les colonnes (titre, cochée, détails de la
 * destination ; jamais le reste des métadonnées).
 */
export type SharedBucketLine = {
  id: string;
  title: string;
  done: boolean;
  doneOn: string | null;
  status: string | null;
  tags: string[];
  favorite: boolean;
};

type Row = {
  id: string;
  title: string;
  done: boolean;
  done_on: string | null;
  status: BucketStatus | null;
  continents: string[];
  trip_types: string[];
  budget: "€" | "€€" | "€€€" | null;
  seasons: string[];
  durations: string[];
  favorite: boolean;
  created_at: Date;
};

/** À appeler dans `withMemberScope` : à vivre d'abord (favoris en tête), puis vécu. */
export async function listSharedBucket(db: Queryable): Promise<SharedBucketLine[]> {
  const rows = (await db.query<Row>(`SELECT * FROM sylas_shared_bucket() ORDER BY done, favorite DESC, created_at, lower(title)`)).rows;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    done: r.done,
    doneOn: r.done_on && isLocalDate(r.done_on) ? r.done_on : null,
    status: r.status && !r.done ? BUCKET_STATUS[r.status] : null,
    tags: bucketTags({ continents: r.continents, tripTypes: r.trip_types, budget: r.budget, seasons: r.seasons, durations: r.durations }),
    favorite: r.favorite,
  }));
}
