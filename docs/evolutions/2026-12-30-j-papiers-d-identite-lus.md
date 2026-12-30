# 2026-12-30 — J — Documents : les papiers d'identité lus par Claude, si Alex le coche

Étape 7 de la refonte d'Inventaire (« les papiers d'identité vont dans Documents, avec une date d'expiration, et SYLAS peut les lire »). Alex a choisi de lever la protection des papiers d'identité (option « C »).

## Ce qui existait déjà

- Les papiers se rangent dans Documents (catégories « Papiers d'identité », « Administratif »…), au coffre chiffré.
- Chaque document a une date d'expiration et un rappel avant l'échéance.
- Un document en PDF est lu par Claude, qui propose la date d'échéance ; Alex l'applique sur la fiche.

## Ce qui change

- Réglages › Documents, panneau **« Lecture par Claude »** : une case **« Laisser Claude lire mes papiers d'identité (PDF) »**, décochée par défaut. La cocher demande une connexion récente.
- Cochée : un papier d'identité en PDF est lu comme les autres documents, et sa date d'expiration est proposée.

## Ce qui part, ce qui ne part pas

- Part : le **texte** du PDF. Le numéro national, le numéro de carte et le numéro de passeport sont masqués avant l'envoi ; le nom, la date de naissance et l'adresse ne le sont pas.
- Ne part pas : une **photo** ou un **scan sans texte** (rien n'a changé : une image ne se masque pas). Une carte photographiée garde sa date saisie à la main.
- Ne part jamais : un document de **santé**.

## Technique

Migration `202612301747_lecture_papiers_identite` (une colonne booléenne, fausse par défaut). `mayBeRead` dans `src/domains/documents/reading.ts`. Décision : ADR 0052, seconde mise à jour du 30/12/2026.
