# Veille légale : un contrôle chaque janvier

- **Date** : 1er janvier 2027
- **Branche** : `claude/veille-legale`, partie de `main` à `038c4de6`
- **Demande d'Alex** : « pour tous les points qui sont légaux je veux un check tout le temps en janvier et me fais une notif : soit propose modif, soit me dis que c'est ok rien ne change ».

## Ce qui est fait

- Le registre des repères légaux de SYLAS : `docs/VEILLE-LEGALE.md` (huit lignes : défraiements, repères fiscaux de Prêt, bail, garantie légale, Strava).
- La décision : ADR 0084. La règle pour les agents : une ligne dans `AGENTS.md`.
- Hors du dépôt : une tâche planifiée de Claude, les 5 et 25 janvier, et le premier relevé (1er janvier 2027), noté dans le registre.

Aucun code ne change.

## Ce qui reste

- Les valeurs 2027 pas encore publiées le 1er janvier (plafond majoré du sport, repères fiscaux des revenus 2027) : au passage du 25 janvier.
- Les repères fiscaux 2027 de `tax-notes.ts` demanderont une pull request quand ils seront publiés.
