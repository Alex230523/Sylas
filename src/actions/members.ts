import { z } from "zod";
import {
  createInvitation,
  invitationInputSchema,
  removeMember,
  revokeInvitation,
  setMemberSpaces,
  spaceGrantsSchema,
} from "../domains/members/members";
import { defineAction } from "./action";

/**
 * Actions sur les proches (lot 16, ADR 0046). Qui entre chez Alex et ce
 * qu'on lui ouvre ne se décide que par Alex lui-même : interdit à toute IA,
 * et connexion récente exigée (Face ID juste avant).
 */

const members = { module: "socle", agents: "forbidden", recentAuth: true } as const;
const userId = z.string().min(1).max(100);

export const inviteMemberAction = defineAction({
  ...members,
  name: "members.invite",
  summary: "Inviter un proche (lien à usage unique, valable sept jours)",
  effect: "create",
  input: invitationInputSchema,
  run: ({ db, actor, meta }, input) => createInvitation(db, input, actor, meta),
});

export const revokeInvitationAction = defineAction({
  ...members,
  name: "members.invitation.revoke",
  summary: "Annuler une invitation pas encore utilisée",
  effect: "delete",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor, meta }, input) => revokeInvitation(db, input.id, actor, meta),
});

export const setMemberSpacesAction = defineAction({
  ...members,
  name: "members.spaces.set",
  summary: "Choisir les espaces ouverts à un proche",
  effect: "update",
  input: z.object({ userId, spaces: spaceGrantsSchema }),
  run: ({ db, actor, meta }, input) => setMemberSpaces(db, input.userId, input.spaces, actor, meta),
});

export const removeMemberAction = defineAction({
  ...members,
  name: "members.remove",
  summary: "Retirer l'accès d'un proche (son compte est supprimé)",
  effect: "delete",
  input: z.object({ userId }),
  run: ({ db, actor, meta }, input) => removeMember(db, input.userId, actor, meta),
});
