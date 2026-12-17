# Lot 20 — Connecteurs du Masterplan 2.0, par paquets

- **Branche** : `lot-20-fiches` (première partie : fiches et paquet Google, Agenda)
- **Livré le** : 17 décembre 2026, pour recette
- **Pourquoi** : le Masterplan 2.0 demande une fiche par intégration avant d'en coder une. Les fiches sont dans le [cahier des intégrations](../cahier-des-charges/integrations.md) ; Alex a choisi les quatre paquets (Google, Pratique, Exports, Sur demande), dans cet ordre.

## Première partie : fiches et Google Agenda

**Fiches.** Chaque intégration demandée a sa fiche : ce qu'elle apporte, l'accès réel (API, export, rien), le coût, les limites, sources datées. Quatre paquets sont proposés ; Maps et le suivi des colis restent soumis à l'accord d'Alex parce qu'ils coûtent.

**Google Agenda**, deux sens, un connecteur par compte Google :

| Fonction                                                                                            | Où                                                    |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Connecteur `google-caldav` : même moteur que l'agenda iCloud, jeton OAuth au lieu d'un mot de passe | `src/connectors/google-caldav.ts`, `caldav/remote.ts` |
| Branchement : seule portée `calendar` (et l'adresse), compte essayé avant d'être gardé              | `src/connectors/google-accounts.ts`                   |
| Retour OAuth commun aux mails et à l'agenda, selon l'usage de la demande                            | `src/connectors/oauth-return.ts`                      |
| Réglages › Agenda : panneau « Google Agenda », reconnexion, message au retour                       | `src/components/settings/calendar-settings.tsx`       |
| Route de départ                                                                                     | `POST /api/calendar/connect/google`                   |

Ce qu'il faut faire une fois chez Google : [brancher-google-agenda.md](../runbooks/brancher-google-agenda.md) (activer l'API CalDAV, ajouter deux portées). Aucune migration.

## Règles

- **Une autorisation, un usage.** L'agenda ne reçoit jamais les portées de Gmail, même pour le même compte (`include_granted_scopes=false`), et un retour d'agenda n'est jamais pris pour une boîte mail.
- **Essayer avant de garder** : la liste des calendriers est lue avec le jeton neuf avant que rien ne soit enregistré.
- **Jeton refusé** : un seul nouvel essai avec un jeton renouvelé, puis « à réautoriser » (Réglages › Agenda › Reconnecter).

## Tests

- Unitaires : `tests/unit/google-agenda.test.ts` (en-têtes Basic et Bearer, portées, demandes d'avant le lot, adresses).
- Intégration : `tests/integration/google-agenda.integration.ts` (aller-retour complet contre les faux Google et CalDAV, reconnexion, case décochée, état à usage unique, jeton renouvelé, « à réautoriser »).
- Bout en bout : `tests/e2e/lot-02.spec.ts` (Réglages › Agenda ouvre Google avec la seule portée de l'agenda).

## Reste à faire (parties suivantes)

- Paquet Google : Contacts (CardDAV, même chemin), Drive en `drive.file`.
- Paquet Pratique : trains SNCB par iRail, Rappels et Notes d'Apple par Raccourcis.
- Paquet Exports : LinkedIn, Wise et Trade Republic en import, exports RGPD.
- Sur demande : Garmin, Slack ; Maps et colis seulement avec l'accord d'Alex (payants).
