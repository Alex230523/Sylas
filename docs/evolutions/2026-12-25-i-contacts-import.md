# 2026-12-25 — I — Étape 16D : importer des contacts depuis un fichier

Demande d'Alex du 22/12 (hors cahier V7).

## Ce qui change pour Alex

- Contacts › **Importer** : un fichier Excel (.xlsx), CSV ou vCard, 2 000 contacts au plus.
- SYLAS reconnaît les colonnes (français, anglais, néerlandais, exports de Google et d'Outlook) ; chacune se corrige.
- Avant tout ajout, trois listes : **à décider** (déjà là, peut-être déjà là, répétés dans le fichier), **nouveaux**, sans nom.
- Un doublon peut être laissé, **complété** (ce qui manque, sans rien remplacer) ou créé quand même.
- Une étiquette peut être posée sur les contacts créés. « Annuler l'import » les retire.

## Choix

- Les contacts créés restent dans SYLAS. Une case, décochée, les crée aussi dans iCloud ; l'annulation ne les en retire pas.
- Compléter une fiche d'iCloud l'envoie aussi à iCloud : c'est écrit dans le choix.
- L'annulation garde les fiches modifiées, reliées ou croisées depuis, et ce qui a été complété.
- Le fichier n'est jamais gardé ; un import ne garde que des nombres.
- Une valeur illisible est laissée de côté et dite. Deux envois du même fichier ne créent pas de doublon.

## Technique

- Aucune dépendance : lecteur ZIP et XML borné en mémoire (`src/lib/unzip.ts`, `import-file.ts`).
- Migration additive `202612251940_contacts_import.sql`. Actions `crm.contacts.import` et `crm.contacts.undo_import`, interdites à
  une IA.

## Ce qui reste

- Anciens classeurs `.xls` et classeurs protégés : refusés, avec la marche à suivre.
- Une seule adresse postale par ligne d'un tableau. Exports réels de Google et d'Outlook non essayés.
