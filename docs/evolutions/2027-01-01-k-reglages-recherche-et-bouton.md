# Réglages, étape 5 : les réglages dans ⌘K, un bouton « Réglages » dans chaque module

Date : 01/01/2027. Branche : `claude/reglages-recherche-et-regler`.

## Ce qui change

- **Palette ⌘K** : les pages de réglage viennent du registre (`src/lib/settings/palette.ts`), plus d'une liste écrite à la main dans la palette. Seize commandes tenues à la main sont remplacées par vingt-six, une par page, nommées « Réglages › Mails », « Réglages › Sport »…
  - Dix pages n'étaient pas dans la palette : Apparence, Messages, Photos et carte, Budget, Agents, Notes, Fond de carte, Proches, Exports de tes services, Système.
  - Un réglage se trouve aussi par un mot-clé du registre (« strava », « passkey », « beeper »). Ces résultats-là passent après les éléments trouvés : taper un mot courant puis Entrée ouvre encore d'abord ce qu'on cherchait.
  - Les deux vues des journaux gardent leur commande (« Journal d'événements », « Journal d'audit »).
- **Bouton « Réglages »** en tête de Tâches, Notes, Agenda, Maison, Streameo et Voyages. Contacts, Sport, Finances, Documents, Messages et le hub l'avaient déjà ; Mails l'a dans sa colonne (« Boîtes branchées »).

## Ce qui change de nom

Les anciennes commandes portaient un résumé (« Sécurité : passkeys, TOTP, sessions »). Elles s'appellent maintenant « Réglages › Sécurité » ; « passkey » ou « totp » les trouve toujours, par les mots-clés.

## Vérifié

- `npm run check` : deux tests unitaires de plus (la palette couvre le registre et ne garde aucune commande de réglage à la main ; chaque module mène à sa page de réglage).
- Bout en bout `reglages-accueil` : ⌘K trouve un réglage par son nom et par un mot-clé ; le bouton des modules.

## Reste

- Règle 8 : modifier par un bouton qui ouvre une fenêtre.
- États encore absents sur neuf lignes de l'accueil.
- Rien n'a été vu avec les données réelles d'Alex.
