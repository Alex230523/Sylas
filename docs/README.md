# Documentation de SYLAS

## Pour commencer

| Document                                 | Pour qui           | Contenu                                                                             |
| ---------------------------------------- | ------------------ | ----------------------------------------------------------------------------------- |
| [../README.md](../README.md)             | Tous               | Ce qu'est SYLAS, démarrage en 5 minutes, commandes, carte du dépôt                  |
| [GUIDE-LOCAL.md](GUIDE-LOCAL.md)         | Développeurs       | Installation locale pas à pas, base de données, tests, dépannage                    |
| [ARCHITECTURE.md](ARCHITECTURE.md)       | Développeurs       | Processus, couches, modèle de données, journal d'événements, parcours d'une requête |
| [SECURITE.md](SECURITE.md)               | Développeurs, Alex | Menaces, accès, authentification, chiffrement, audit, sauvegardes                   |
| [DESIGN.md](DESIGN.md)                   | Développeurs       | Design system « clair et calme » : couleurs, typographie, composants, accessibilité |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | Développeurs       | Méthode, définition de « terminé », recettes de code courantes                      |
| [../AGENTS.md](../AGENTS.md)             | Agents de code     | Règles du projet pour Claude Code et les autres agents                              |

## Le projet

| Dossier                                                           | Contenu                                                                                                                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [cahier-des-charges/](cahier-des-charges/README.md)               | Cahier des charges vivant : un fichier par module (20 modules), automatisations, connecteurs                                                                     |
| [lots/](lots/README.md)                                           | Feuille de route en 10 lots et note détaillée de chaque lot livré                                                                                                |
| [recette/](recette/README.md)                                     | Ce qui a été vérifié à chaque livraison, et la liste à vérifier par Alex                                                                                         |
| [evolutions/](evolutions/README.md)                               | Changements livrés hors du découpage en lots                                                                                                                     |
| [communication/](communication/README.md)                         | Chantier V7 Mails, Contacts, Messages et Agenda : dix étapes, audit, checklist par exigence                                                                      |
| [decisions/](decisions/README.md)                                 | Fiches de décision (ADR) : chaque choix structurant et sa raison                                                                                                 |
| [runbooks/](runbooks/README.md)                                   | Procédures d'exploitation et de secours : installer, mettre à jour, restaurer, accès d'urgence ; brancher les boîtes mail, la clé Claude, Siri, les applications |
| [../packages/contrat-sylas/](../packages/contrat-sylas/README.md) | Contrat SYLAS : l'API qu'une application expose pour rejoindre le méga hub                                                                                       |

## État au 2 décembre 2026

| Lot | Sujet                    | État                                                                              |
| --- | ------------------------ | --------------------------------------------------------------------------------- |
| 00  | Socle et sécurité        | Livré, en recette ([note](lots/LOT-00.md), [recette](recette/VERIFICATION-00.md)) |
| 01  | Agenda et tâches         | Livré, en recette ([note](lots/LOT-01.md), [recette](recette/VERIFICATION-01.md)) |
| 02  | Mails et IA (+ méga hub) | Livré, en recette ([note](lots/LOT-02.md), [recette](recette/VERIFICATION-02.md)) |

Source de départ : le plan directeur « SYLAS — Plan directeur » (30–31 octobre 2026) et la maquette « SYLAS — Cockpit HUD », résumés dans [cahier-des-charges/README.md](cahier-des-charges/README.md).
