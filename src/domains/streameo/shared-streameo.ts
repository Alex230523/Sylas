import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { mediaLabel, progressPct, safeMediaUrl } from "./format";
import { forgetWatch, getMediaSettings, listHistory, listResume, type MediaWatch } from "./watch";

/**
 * L'espace « Streameo » des proches (lot 16, ADR 0046). Alex relie un profil
 * de Streameo à un proche ; le proche voit la reprise et l'historique de SES
 * profils, jamais ceux d'Alex ni d'un autre proche. En écriture, il peut
 * « oublier » une lecture de ses profils. Toute lecture passe par ici.
 */

export type ProfileSharing = { id: string; name: string; memberUserId: string | null };

/** Les profils de Streameo et le proche relié à chacun (Réglages › Proches). */
export async function profilesForSharing(db: Queryable): Promise<ProfileSharing[]> {
  return (await db.query<ProfileSharing>(`SELECT id, name, member_user_id AS "memberUserId" FROM media_profiles ORDER BY name`)).rows;
}

export const profileAssignSchema = z.object({ profileId: z.string().min(1).max(100), userId: z.string().min(1).max(100).nullable() });

/** Relie un profil à un proche (ou le délie, `userId: null`). Un profil n'a qu'un proche. */
export async function assignProfile(
  db: Queryable,
  input: z.input<typeof profileAssignSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  const data = profileAssignSchema.parse(input);
  await withTransaction(db, async (client) => {
    if (data.userId) {
      const member = await client.query(`SELECT 1 FROM "user" WHERE id = $1 AND role = 'member'`, [data.userId]);
      if (!member.rowCount) throw new AppError("NOT_FOUND", "proche introuvable");
    }
    const updated = await client.query(
      `UPDATE media_profiles SET member_user_id = $2 WHERE id = $1 AND member_user_id IS DISTINCT FROM $2 RETURNING id`,
      [data.profileId, data.userId],
    );
    if (!updated.rowCount) {
      const exists = await client.query(`SELECT 1 FROM media_profiles WHERE id = $1`, [data.profileId]);
      if (!exists.rowCount) throw new AppError("NOT_FOUND", "profil introuvable");
      return;
    }
    await emitEvent(client, { type: "member.streameo_profile_assigned", actor, payload: { assigned: data.userId !== null } });
    await audit(client, {
      actor,
      action: "members.streameo_profile_assigned",
      target: data.profileId,
      details: { userId: data.userId },
      ...meta,
    });
  });
}

export type SharedWatch = {
  id: string;
  label: string;
  progress: number | null;
  url: string | null;
  profileName: string;
  finishedOn?: Date;
};
export type MemberStreameo = { profiles: string[]; resume: SharedWatch[]; history: SharedWatch[]; streameoUrl: string | null };

function view(w: MediaWatch, baseUrl: string | null): SharedWatch {
  return {
    id: w.id,
    label: mediaLabel(w),
    progress: progressPct(w.positionSeconds, w.durationSeconds),
    url: safeMediaUrl(w.url, baseUrl),
    profileName: w.profileName,
  };
}

/** Ce que le proche voit : ses profils, leur reprise, leurs 20 derniers visionnages. */
export async function memberStreameo(db: Queryable, userId: string, now = new Date()): Promise<MemberStreameo> {
  const profiles = (
    await db.query<{ id: string; name: string }>(`SELECT id, name FROM media_profiles WHERE member_user_id = $1 ORDER BY name`, [userId])
  ).rows;
  const { baseUrl } = await getMediaSettings(db);
  const resume: SharedWatch[] = [];
  const history: SharedWatch[] = [];
  for (const p of profiles) {
    resume.push(...(await listResume(db, { profileId: p.id }, now)).map((w) => view(w, baseUrl)));
    history.push(
      ...(await listHistory(db, { profileId: p.id, limit: 20 })).map((h) => ({ ...view(h, baseUrl), finishedOn: h.finishedOn })),
    );
  }
  history.sort((a, b) => b.finishedOn!.getTime() - a.finishedOn!.getTime());
  return { profiles: profiles.map((p) => p.name), resume: resume.slice(0, 24), history: history.slice(0, 20), streameoUrl: baseUrl };
}

/** Le proche oublie une lecture d'un de SES profils ; celle d'un autre profil est « introuvable ». */
export async function forgetMemberWatch(db: Queryable, userId: string, watchId: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(watchId).success) throw new AppError("NOT_FOUND", "lecture introuvable");
  await withTransaction(db, async (client) => {
    const mine = await client.query(
      `SELECT 1 FROM media_watch w JOIN media_profiles p ON p.id = w.profile_id WHERE w.id = $1 AND p.member_user_id = $2 FOR UPDATE OF w`,
      [watchId, userId],
    );
    if (!mine.rowCount) throw new AppError("NOT_FOUND", "lecture introuvable");
    await forgetWatch(client, watchId, actor);
  });
}
