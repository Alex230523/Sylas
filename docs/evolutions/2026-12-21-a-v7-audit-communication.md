# 2026-12-21 — A — Communication V7, étape 01 : audit

Début du chantier « Mails, Contacts, Messagerie et Agenda · V7 » remis par Alex le 21/12/2026 (dix étapes, suivi
dans [docs/communication/](../communication/README.md)).

Cette étape ne change aucun code : elle cartographie l'existant de `main` (`2ce8837`) et les écarts.

- [AUDIT-01.md](../communication/AUDIT-01.md) : ce qui existe dans Mails, Contacts et Messages, les constats MSG1
  vérifiés (toujours exacts), la matrice des capacités par connecteur (code, droit accordé, consentement nécessaire,
  documenté, inconnu), les tests de référence, la requête en lecture seule qui donne les volumes réels sur le Mac,
  les références visuelles et ce qui demandera l'accord d'Alex plus tard.
- [CHECKLIST.md](../communication/CHECKLIST.md) : chaque exigence (MSG, C, M) avec son état de départ et son étape.

Constats qui orientent la suite : Messages n'a pas de fil durable (préalable de tout le reste) ; ouvrir un mail ne
le marque lu nulle part (la file `mark_read` existe mais n'est jamais alimentée) ; toute évolution de `releve.py`
demandera `agent.py update` sur le Mac ; le thème verre de MAIL 1 remplacera en partie l'ADR 0036 à l'étape 03.

Tests de référence (avant modification) : unitaires 73/73, intégration 77/77, Python OK, bout en bout des trois modules
43/43 (avec le socle dont ils dépendent). Sans migration.
