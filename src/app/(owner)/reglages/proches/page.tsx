import Link from "@/components/link";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { Panel } from "@/components/hud";
import { MembersSettings } from "@/components/members/members-settings";
import { SharedCalendars } from "@/components/members/shared-calendars";
import { StreameoProfiles } from "@/components/members/streameo-profiles";
import { TripSharing } from "@/components/members/trip-sharing";
import { tripsForSharing } from "@/domains/travel/shared-trips";
import { formatDateRange, TRIP_STATUS_LABELS } from "@/domains/travel/format";
import { profilesForSharing } from "@/domains/streameo/shared-streameo";
import { calendarsForSharing } from "@/domains/calendar/shared-calendar";
import { listInvitations, listMembers, MAX_MEMBERS, SPACES } from "@/domains/members/members";
import { isRecentAuth } from "@/lib/auth/owner";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Proches" };

/**
 * Réglages › Proches (lot 16, ADR 0046) : inviter jusqu'à cinq proches,
 * choisir les espaces qu'on leur ouvre, retirer un accès. Chaque geste exige
 * une connexion de moins de 30 minutes.
 */
export default async function MembersSettingsPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const [members, invitations, calendars, profiles, trips] = await Promise.all([
    listMembers(pool),
    listInvitations(pool),
    calendarsForSharing(pool),
    profilesForSharing(pool),
    tripsForSharing(pool),
  ]);
  const spaces = Object.entries(SPACES).map(([id, s]) => ({ id, label: s.label, hint: s.hint, levels: [...s.levels] }));
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Proches</h1>
        <p className="page-intro">
          Cinq proches au plus. Tu choisis les espaces que tu leur ouvres ; le reste — finances, mails, journal, santé, documents — reste à
          toi seul. Ils entrent avec leur passkey et un second facteur, et par Tailscale (<Link href="/reglages/systeme">ton réseau</Link>).
        </p>
      </div>
      {!isRecentAuth(session.sessionCreatedAt) && (
        <section className="panel" aria-labelledby="confirmer">
          <h2 id="confirmer" className="lbl">
            <span>Confirmer ton identité</span>
          </h2>
          <p className="tiny soft">Inviter, ouvrir un espace ou retirer un accès demande une confirmation de moins de 30 minutes.</p>
          <ReconfirmIdentity />
        </section>
      )}
      <SettingsStage stage="branchements">
        <Panel
          id="proches"
          title={`Proches (${members.length + invitations.filter((i) => i.status === "pending").length}/${MAX_MEMBERS})`}
          span={12}
        >
          <MembersSettings
            members={members.map((m) => ({
              ...m,
              createdAt: m.createdAt.toISOString(),
              lastSignInAt: m.lastSignInAt?.toISOString() ?? null,
            }))}
            invitations={invitations.map((i) => ({ ...i, createdAt: i.createdAt.toISOString(), expiresAt: i.expiresAt.toISOString() }))}
            spaces={spaces}
            full={members.length + invitations.filter((i) => i.status === "pending").length >= MAX_MEMBERS}
          />
        </Panel>
      </SettingsStage>
      <SettingsStage stage="comportement">
        <Panel id="calendriers" title="Calendrier commun" span={12}>
          <p className="tiny soft">
            Les proches qui ont l&apos;espace « Calendrier » voient les événements des calendriers partagés : titre, moment, lieu. Jamais
            les notes ni les invités. Astuce : un calendrier « Commun » dans Apple Calendar.
          </p>
          <SharedCalendars calendars={calendars} />
        </Panel>
        <Panel id="streameo" title="Profils Streameo" span={12}>
          <p className="tiny soft">
            Un proche qui a l&apos;espace « Streameo » voit la reprise et l&apos;historique des profils reliés à lui, jamais les autres.
          </p>
          <StreameoProfiles profiles={profiles} members={members.map((m) => ({ id: m.id, name: m.name }))} />
        </Panel>
        <Panel id="voyages" title="Voyages partagés" span={12}>
          <p className="tiny soft">
            Un proche qui a l&apos;espace « Vacances » voit les voyages partagés avec lui : itinéraire, checklist et photos. Jamais le
            budget, les dépenses ni le carnet.
          </p>
          <TripSharing
            trips={trips.map((t) => ({
              id: t.id,
              title: t.title,
              when: t.startsOn && t.endsOn ? formatDateRange(t.startsOn, t.endsOn) : TRIP_STATUS_LABELS[t.status],
              memberIds: t.memberIds,
            }))}
            members={members.map((m) => ({ id: m.id, name: m.name }))}
          />
        </Panel>
      </SettingsStage>
    </div>
  );
}
