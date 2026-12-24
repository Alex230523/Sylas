# Communication V7 — Mails, Contacts, Messages et Agenda

Chantier remis par Alex le 21/12/2026 : « SYLAS · Mails, Contacts, Messagerie et Agenda · V7 » (48 pages). Il réunit
trois parties qui forment un seul chantier : la messagerie instantanée (MSG1 à MSG10), les contacts (C1 à C12) et
les mails avec l'aide à la rédaction (sections 1 à 13 de la V3, notées M1 à M13). Le document lui-même reste hors du
dépôt ; ce dossier en garde le suivi.

Une étape à la fois, sur le numéro donné par Alex, une branche et une pull request vers `main` par étape.

## Règles qui priment

- Messages et Mails restent deux modules distincts ; Contacts les relie.
- Les projets viennent exclusivement des casquettes-projets existantes (`projectContexts`, plan unique 01). Aucun
  projet créé, importé ou prérempli depuis une conversation, un expéditeur ou une suggestion.
- Couple, Famille, Amis, Foyer et Vacances restent des catégories, jamais des projets (règle du plan unique).
- Aucun envoi réel, aucune suppression distante, aucune écriture iCloud non validée pendant les essais.
- Les images de référence (MAIL 1 à 4, CONTACT 1 à 7, MESSAGERIE 1) sont des références visuelles, jamais des données.
  Elles ne sont pas versionnées dans le dépôt (captures promotionnelles de tiers).
- La lecture synchronisée des Messages (MSG8) remplace l'ancienne exclusion des messageries de la V3 (M7) ; la lecture
  des mails ne change pas.
- Exclus de la V7 : questions libres sur les discussions, personnalisation esthétique par fil, mise en attente
  (« Snooze ») des fils de Messages, mémoire relationnelle synthétique, modèles de mails, constructeur de newsletters.

## Les dix étapes

| Étape | Contenu (V5 + insertions V7)                                                                                         | Contrôle de passage                                                            | État                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 01    | Audit du dépôt et des capacités : M1–M3, M13, C1, MSG1                                                               | Carte de l'existant et des écarts ; tests de référence conservés               | Fait ([audit](AUDIT-01.md))                                        |
| 02    | Identités et liens : C1, C7, C8, modèle temporel C10–C12, M5, M8 ; MSG2 et MSG3 (contrat, migration, groupes, privé) | Migration réversible et idempotente, rien d'involontaire vers iCloud           | Fait (#172, #173, #174)                                            |
| 03    | Thème et composants communs : M4, M9, C2, MSG4                                                                       | Même langage visuel sur Contacts, Mails et Messages aux largeurs cibles        | Fait (#175)                                                        |
| 04    | Annuaire, fiches, organisations, fiche flottante, exports : C3–C5, C7, M8 ; MSG5 (menu, classement, liste)           | Un même identifiant ouvre la bonne personne et le bon fil depuis chaque module | Fait (#176), sans MSG5                                             |
| 05    | Mails et Messages : M5–M8, C5 ; MSG7, MSG8 puis MSG6 (résumé)                                                        | Aller-retour sans perte ; aucun accusé de lecture depuis un aperçu             | Fait (#177, #179)                                                  |
| 06    | Calendrier et activité : C6, C8                                                                                      | Une invitation seule ne devient jamais une rencontre                           | Fait (#178)                                                        |
| 07    | Rédaction : M10–M11, bouton de bout en bout puis les 17 capacités ; MSG9 (réponses, vocaux, pièces jointes)          | Rendus HTML et texte vérifiés sur les deux connecteurs simulés                 | Livrée (#180)                                                      |
| 08    | Recherche commune et complétion des fiches : M12, C3, C8, C11, C12                                                   | Réponses vérifiables, corrections réversibles                                  | Livrée (#181)                                                      |
| 09    | Carte et réseau : C9–C11 (voyages, arbre, évolution) ; notifications, gestes, diagnostic MSG                         | Homonymes, incertitudes, groupes superposés, absence de localisation           | Livrée (#182, #184)                                                |
| 10    | Suivis, transformations, cadeaux, rappels, Aujourd'hui, C12, recette M12–M13 et MSG10                                | Matrice des résultats, captures comparées aux douze références                 | 10A, 10B (#186), 10C (#189) ; 10D en revue ([recette](RECETTE.md)) |

Résultats de la recette et ce qui manque encore : [RECETTE.md](RECETTE.md). Suivi détaillé par exigence : [CHECKLIST.md](CHECKLIST.md). Capacités par connecteur : [AUDIT-01.md](AUDIT-01.md#capacités). Zones de rédaction et assistant : [EDITEURS.md](EDITEURS.md).
