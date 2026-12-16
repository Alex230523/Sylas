# Proches invités (`members`, lot 16)

Alex ouvre SYLAS à cinq proches au plus ([ADR 0046](../../../docs/decisions/0046-membres-et-espaces-partages.md)). Ce dossier tient les invitations, les comptes des proches et les espaces qui leur sont ouverts. Les écritures passent par les actions `members.*` ([src/actions/members.ts](../../actions/members.ts)) ; seule la création du compte depuis un lien (`claimInvitation`, `completeInvitation`) est appelée directement par `POST /api/invitation`, car le proche n'a pas encore de session.

## Tables (migration 0036)

| Table                | Rôle                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `user.role`          | `owner` ou `member`, fixé par le trigger `user_role_guard` : premier compte propriétaire, rôle immuable, cinq proches au plus |
| `member_spaces`      | Espaces ouverts à un proche : `maison`, `streameo`, `calendrier` (lecture seule), `vacances`, `livres` ; `read` ou `write`    |
| `member_invitations` | Liens d'invitation : empreinte SHA-256 du jeton (jamais le jeton), prénom, espaces prévus, expiration, usage, annulation      |

## Fonctions

- `createInvitation` : vérifie les places (proches + invitations en cours), crée le jeton `sylas_inv_…` (256 bits), ne garde que son empreinte, renvoie le jeton une seule fois.
- `openInvitation` : l'invitation encore valable pour un jeton, ou `null` (usée, annulée, expirée, inconnue : même réponse).
- `claimInvitation` / `releaseInvitation` : réserve le lien avant la création du compte, le libère si elle échoue.
- `completeInvitation` : rattache le compte créé, écrit ses espaces, `member.joined` et l'audit `auth.member_created` au nom du proche.
- `revokeInvitation`, `setMemberSpaces`, `removeMember` (supprime le compte : sessions, passkeys et espaces suivent en cascade), `listMembers`, `listInvitations`, `memberSpaces`.

## Événements émis

`member.invited`, `member.invitation_revoked`, `member.joined`, `member.spaces_changed`, `member.removed`. Aucun ne porte de prénom ni d'email.

## Écrans

- Réglages › Proches (`/reglages/proches`) : Alex.
- `/invitation/:jeton` : création du compte d'un proche.
- `/proches` et `/proches/securite` : l'espace d'un proche.

## Limites

- Espaces ouverts à ce jour : Livres (`src/domains/inventory/shared-library.ts`, partie 2), Calendrier (`src/domains/calendar/shared-calendar.ts`, partie 3), Maison (`src/domains/home/shared-home.ts`, partie 4), Streameo (`src/domains/streameo/shared-streameo.ts`, partie 5), Vacances (`src/domains/travel/shared-trips.ts`, partie 6) ; Row-Level Security viendra ensuite.
- La règle : une action déclare son espace (`space`), `runAction` relit les espaces du proche (`loadSpaceGrants`, `src/lib/spaces.ts`) avant de décider.
