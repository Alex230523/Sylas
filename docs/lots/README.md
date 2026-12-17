# Lots

Un lot ne démarre qu'une fois le précédent **validé par sa recette**, comme sur Parasport Manager. Chaque lot livré a sa note (`LOT-XX.md`) : périmètre, décisions, modèle de données, limites. Les modules et automatisations de chaque lot sont détaillés dans le [cahier des charges](../cahier-des-charges/README.md).

| Lot | Sujet                                                 | Modules                                                                                                                         | État              |
| --- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 00  | [Socle et sécurité](LOT-00.md)                        | Socle et sécurité (+ automatisation « Santé du système »)                                                                       | Livré, en recette |
| 01  | [Agenda et tâches](LOT-01.md)                         | Cockpit, Agenda, Tâches                                                                                                         | Livré, en recette |
| 02  | [Mails et IA](LOT-02.md)                              | Mails + tri IA, Assistant SYLAS, Centre d'automatisations, Méga hub                                                             | Livré, en recette |
| 03  | [CRM, santé, documents](LOT-03.md)                    | CRM perso/pro, Santé, Documents et admin                                                                                        | Livré, en recette |
| 04  | [Finances](LOT-04.md)                                 | Finances (Actual Budget, Enable Banking)                                                                                        | Livré, en recette |
| 05  | [Sport et journal](LOT-05.md)                         | Sport, Journal et habitudes                                                                                                     | Livré, en recette |
| 06  | [Mémoire de vie](LOT-06.md)                           | Hall of Fame et objectifs, Voyages et souvenirs                                                                                 | Livré, en recette |
| 07  | [Notes et Homestead](LOT-07.md)                       | Notes (recherche par le sens), Homestead                                                                                        | Livré, en recette |
| 08  | [Inventaire](LOT-08.md)                               | Inventaire digital                                                                                                              | Livré, en recette |
| 09  | [Maison connectée et Streameo](LOT-09.md)             | Maison connectée et Streameo                                                                                                    | Livré, en recette |
| 10  | [Plan 3D du Homestead](LOT-10.md)                     | Homestead (plan 3D, réseaux, entretien)                                                                                         | Livré, en recette |
| 11  | [Trouvailles du Homestead](LOT-11.md)                 | Homestead (catalogue, idées, liens, ajout rapide)                                                                               | Livré, en recette |
| 12  | [Bibliothèque en 3D](LOT-12.md)                       | Inventaire et Maison (« Chez moi », meubles, place de chaque livre)                                                             | Livré, en recette |
| 12B | [Objets dans les meubles et déménagement](LOT-12B.md) | Inventaire (catégories à deux niveaux, objets rangés, cartons)                                                                  | Livré, en recette |
| 13  | [Remise à plat (Masterplan 2.0)](LOT-13.md)           | Budget en euros, réservation de l'IA, ADR 0043 à 0050                                                                           | Livré, en recette |
| 14  | [Cloud-lite (SYLAS sans NAS)](LOT-14.md)              | Déploiement sur le Mac et sur un serveur, sauvegarde Google Drive                                                               | Livré, en recette |
| 14B | [Interface : menu latéral et Aujourd'hui](LOT-14B.md) | Coquille, page Aujourd'hui, Réglages › Système, concentration                                                                   | Livré, en recette |
| 15  | [Couche d'actions](LOT-15.md)                         | Toutes les écritures d'Alex passent par les actions (242) ; restent connexions, appels extérieurs, assistant                    | Livré, en recette |
| 16  | [Proches et espaces partagés](LOT-16.md)              | Comptes des proches, invitations ; les cinq espaces partagés ; seconde barrière dans la base (Row-Level Security)               | Livré, en recette |
| 17  | [Agents, MCP local, matrice d'autonomie](LOT-17.md)   | Agents (jeton, modules, débit, règles, journal, arrêt général), matrice par le serveur ; MCP pour Claude Desktop et Claude Code | En cours          |
| 18  | [IA multifournisseur](LOT-18.md)                      | Fournisseur neutre, Ollama en local, politique des données par catégorie, routage par usage et secours                          | Livré, en recette |

Critère de passage d'un lot : CI verte, recette d'Alex signée dans `docs/recette/VERIFICATION-XX.md`, module activé par son interrupteur.

Lot 19 — [Hors ligne v1](LOT-19.md) : copie chiffrée des tâches, de l'agenda et des notes sur l'appareil, page Hors ligne, synchro rejouable et conflits montrés. Livré, en recette.
