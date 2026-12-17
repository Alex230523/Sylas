import { randomBytes } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { sha256 } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { loadSpaceGrants, SHARED_SPACES, type SharedSpace, type SpaceGrant, type SpaceLevel } from "../../lib/spaces";

/**
 * Les proches d'Alex (lot 16, ADR 0046) : cinq au plus, invités par un lien
 * à usage unique, avec les espaces qu'il leur ouvre. Ce fichier ne crée pas
 * le compte lui-même (c'est Better Auth, appelé par la route d'invitation) :
 * il garde les invitations et les espaces.
 *
 * Ce qu'un proche peut faire dans un espace se décide dans la couche
 * d'actions (`space` d'une action, `src/lib/spaces.ts`).
 */

export const MAX_MEMBERS = 5;
export const INVITATION_DAYS = 7;
const TOKEN_PREFIX = "sylas_inv_";

export const SPACES: Record<SharedSpace, { label: string; hint: string; levels: readonly SpaceLevel[] }> = {
  maison: { label: "Maison", hint: "piloter les appareils (sauf serrures, alarme et portes)", levels: ["read", "write"] },
  streameo: { label: "Streameo", hint: "regarder, reprendre où on en était", levels: ["read", "write"] },
  calendrier: { label: "Calendrier", hint: "voir les événements communs", levels: ["read"] },
  vacances: { label: "Vacances", hint: "organiser les voyages partagés", levels: ["read", "write"] },
  livres: { label: "Livres", hint: "parcourir la bibliothèque, emprunter", levels: ["read", "write"] },
  wishlist: { label: "Wishlist", hint: "voir les envies d'Alex, dire « déjà pris » (Alex ne le voit pas)", levels: ["read", "write"] },
  "bucket-list": { label: "Bucket list", hint: "voir ce qu'Alex rêve de vivre", levels: ["read"] },
};
export type Space = SharedSpace;
export const SPACE_IDS = SHARED_SPACES;
export type { SpaceGrant, SpaceLevel };

export const spaceGrantSchema = z
  .object({ space: z.enum(SPACE_IDS), level: z.enum(["read", "write"]) })
  .refine((g) => SPACES[g.space].levels.includes(g.level), "cet espace se consulte seulement (calendrier, bucket list)");
export const spaceGrantsSchema = z
  .array(spaceGrantSchema)
  .max(SPACE_IDS.length)
  .refine((grants) => new Set(grants.map((g) => g.space)).size === grants.length, "un espace en double");

export const invitationInputSchema = z.object({
  name: z.string().trim().min(1, "un prénom").max(80),
  spaces: spaceGrantsSchema.default([]),
});

export type Invitation = {
  id: string;
  name: string;
  spaces: SpaceGrant[];
  createdAt: Date;
  expiresAt: Date;
  status: "pending" | "used" | "expired" | "revoked";
};

export type Member = {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  spaces: SpaceGrant[];
  /** Passkey ET second facteur, comme pour Alex (ADR 0046). */
  securityComplete: boolean;
  lastSignInAt: Date | null;
};

type InvitationRow = {
  id: string;
  name: string;
  spaces: SpaceGrant[];
  created_at: Date;
  expires_at: Date;
  used_at: Date | null;
  revoked_at: Date | null;
};

function statusOf(row: InvitationRow, now: Date): Invitation["status"] {
  if (row.revoked_at) return "revoked";
  if (row.used_at) return "used";
  return row.expires_at <= now ? "expired" : "pending";
}

const toInvitation = (row: InvitationRow, now: Date): Invitation => ({
  id: row.id,
  name: row.name,
  spaces: row.spaces,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  status: statusOf(row, now),
});

/** Les proches et les invitations encore ouvertes comptent ensemble pour la limite de cinq. */
async function seatsTaken(db: Queryable, now: Date): Promise<number> {
  const row = (
    await db.query<{ n: number }>(
      `SELECT (SELECT count(*) FROM "user" WHERE role = 'member')
            + (SELECT count(*) FROM member_invitations WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > $1) AS n`,
      [now],
    )
  ).rows[0]!;
  return Number(row.n);
}

/**
 * Crée une invitation et rend le lien à transmettre (une seule fois : seule
 * son empreinte est gardée).
 */
export async function createInvitation(
  db: Queryable,
  input: z.input<typeof invitationInputSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
  now = new Date(),
): Promise<{ invitation: Invitation; token: string }> {
  const data = invitationInputSchema.parse(input);
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return withTransaction(db, async (client) => {
    // Deux invitations faites en même temps ne doivent pas dépasser la limite.
    await client.query(`SELECT pg_advisory_xact_lock(5141700046)`);
    if ((await seatsTaken(client, now)) >= MAX_MEMBERS) {
      throw new AppError("CONFLICT", "cinq proches au plus, invitations en cours comprises");
    }
    const expires = new Date(now.getTime() + INVITATION_DAYS * 24 * 3600 * 1000);
    const row = (
      await client.query<InvitationRow>(
        `INSERT INTO member_invitations (token_hash, name, spaces, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, spaces, created_at, expires_at, used_at, revoked_at`,
        [sha256(token), data.name, JSON.stringify(data.spaces), now, expires],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "member.invited", actor, payload: { invitationId: row.id, spaces: data.spaces.length } });
    await audit(client, {
      actor,
      action: "members.invited",
      target: row.id,
      details: { spaces: data.spaces.map((s) => `${s.space}:${s.level}`) },
      ...meta,
    });
    return { invitation: toInvitation(row, now), token };
  });
}

export async function revokeInvitation(
  db: Queryable,
  id: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE member_invitations SET revoked_at = now() WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
      [id],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "invitation introuvable ou déjà utilisée");
    await emitEvent(client, { type: "member.invitation_revoked", actor, payload: { invitationId: id } });
    await audit(client, { actor, action: "members.invitation_revoked", target: id, ...meta });
  });
}

export async function listInvitations(db: Queryable, now = new Date()): Promise<Invitation[]> {
  const rows = (
    await db.query<InvitationRow>(
      `SELECT id, name, spaces, created_at, expires_at, used_at, revoked_at FROM member_invitations
        WHERE used_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC`,
    )
  ).rows;
  return rows.map((r) => toInvitation(r, now));
}

/** Ce que montre la page d'invitation, avant la création du compte. Rien si le lien ne vaut plus. */
export async function openInvitation(db: Queryable, token: string, now = new Date()): Promise<Invitation | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 100) return null;
  const row = (
    await db.query<InvitationRow>(
      `SELECT id, name, spaces, created_at, expires_at, used_at, revoked_at FROM member_invitations WHERE token_hash = $1`,
      [sha256(token)],
    )
  ).rows[0];
  if (!row) return null;
  const invitation = toInvitation(row, now);
  return invitation.status === "pending" ? invitation : null;
}

/**
 * Réserve l'invitation avant de créer le compte : un lien ne sert qu'une fois,
 * même cliqué deux fois en même temps. Rend son identifiant.
 */
export async function claimInvitation(db: Queryable, token: string, now = new Date()): Promise<{ id: string; spaces: SpaceGrant[] }> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 100) throw new AppError("NOT_FOUND", "invitation introuvable ou expirée");
  const row = (
    await db.query<{ id: string; spaces: SpaceGrant[] }>(
      `UPDATE member_invitations SET used_at = $2
        WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > $2
        RETURNING id, spaces`,
      [sha256(token), now],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "invitation introuvable ou expirée");
  return row;
}

/** Le compte n'a pas pu être créé : l'invitation redevient utilisable. */
export async function releaseInvitation(db: Queryable, invitationId: string): Promise<void> {
  await db.query(`UPDATE member_invitations SET used_at = NULL WHERE id = $1 AND used_by IS NULL`, [invitationId]);
}

/** Le compte du proche existe : on le relie à l'invitation et on lui ouvre ses espaces. */
export async function completeInvitation(
  db: Queryable,
  invitationId: string,
  userId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ spaces: SpaceGrant[] }>(
        `UPDATE member_invitations SET used_by = $2 WHERE id = $1 AND used_at IS NOT NULL AND used_by IS NULL RETURNING spaces`,
        [invitationId, userId],
      )
    ).rows[0];
    if (!row) throw new AppError("CONFLICT", "invitation déjà rattachée à un compte");
    const role = (await client.query<{ role: string }>(`SELECT role FROM "user" WHERE id = $1`, [userId])).rows[0]?.role;
    if (role !== "member") throw new AppError("CONFLICT", "ce compte n'est pas celui d'un proche");
    await writeSpaces(client, userId, row.spaces);
    const actor: Actor = `member:${userId}`;
    await emitEvent(client, { type: "member.joined", actor, payload: { invitationId } });
    await audit(client, { actor, action: "auth.member_created", target: userId, details: { invitation: invitationId }, ...meta });
  });
}

async function writeSpaces(db: Queryable, userId: string, grants: SpaceGrant[]): Promise<void> {
  await db.query(`DELETE FROM member_spaces WHERE user_id = $1`, [userId]);
  for (const grant of grants) {
    await db.query(`INSERT INTO member_spaces (user_id, space, level) VALUES ($1, $2, $3)`, [userId, grant.space, grant.level]);
  }
}

export async function setMemberSpaces(
  db: Queryable,
  userId: string,
  input: z.input<typeof spaceGrantsSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  const grants = spaceGrantsSchema.parse(input);
  await withTransaction(db, async (client) => {
    await assertMember(client, userId);
    await writeSpaces(client, userId, grants);
    await emitEvent(client, { type: "member.spaces_changed", actor, payload: { spaces: grants.length } });
    await audit(client, {
      actor,
      action: "members.spaces_updated",
      target: userId,
      details: { spaces: grants.map((g) => `${g.space}:${g.level}`) },
      ...meta,
    });
  });
}

/**
 * Retire l'accès d'un proche : son compte est supprimé, avec ses sessions, ses
 * passkeys et ses espaces. Ce qu'il a fait reste dans le journal, à son nom.
 */
export async function removeMember(
  db: Queryable,
  userId: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  await withTransaction(db, async (client) => {
    await assertMember(client, userId);
    await client.query(`DELETE FROM "user" WHERE id = $1 AND role = 'member'`, [userId]);
    await emitEvent(client, { type: "member.removed", actor, payload: {} });
    await audit(client, { actor, action: "members.removed", target: userId, ...meta });
  });
}

async function assertMember(db: Queryable, userId: string): Promise<void> {
  const found = await db.query(`SELECT 1 FROM "user" WHERE id = $1 AND role = 'member'`, [userId]);
  if (!found.rowCount) throw new AppError("NOT_FOUND", "proche introuvable");
}

export async function listMembers(db: Queryable): Promise<Member[]> {
  const rows = (
    await db.query<{
      id: string;
      name: string;
      email: string;
      created_at: Date;
      two_factor: boolean | null;
      passkeys: number;
      spaces: SpaceGrant[] | null;
      last_sign_in: Date | null;
    }>(
      `SELECT u.id, u.name, u.email, u."createdAt" AS created_at, u."twoFactorEnabled" AS two_factor,
              (SELECT count(*)::int FROM passkey p WHERE p."userId" = u.id) AS passkeys,
              (SELECT json_agg(json_build_object('space', s.space, 'level', s.level) ORDER BY s.space)
                 FROM member_spaces s WHERE s.user_id = u.id) AS spaces,
              (SELECT max(s."createdAt") FROM session s WHERE s."userId" = u.id) AS last_sign_in
         FROM "user" u WHERE u.role = 'member' ORDER BY u."createdAt"`,
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    createdAt: r.created_at,
    spaces: r.spaces ?? [],
    securityComplete: r.two_factor === true && r.passkeys > 0,
    lastSignInAt: r.last_sign_in,
  }));
}

/** Les espaces ouverts à un proche (vide pour un compte inconnu ou pour Alex). */
export async function memberSpaces(db: Queryable, userId: string): Promise<SpaceGrant[]> {
  return loadSpaceGrants(db, userId);
}
