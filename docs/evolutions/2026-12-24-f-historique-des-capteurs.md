# Maison : historique des capteurs d'ambiance choisis (lot C, première partie)

- **Date** : 24 décembre 2026
- **Branche** : `claude/maison-historique-capteurs`, partie de `main` à `bcfc428`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés » du 23 décembre 2026, section 5. Décision : [ADR 0059](../decisions/0059-historique-des-capteurs.md).

## Ce qui change

- **Maison › Qualité de l'air et environnement** : Alex choisit les capteurs d'ambiance dont SYLAS garde l'historique (température, humidité, CO₂, particules, COV, lumière, niveau sonore, pression). Par pièce : dernière valeur et son âge, étendue des dernières 24 heures, courbe de la moyenne du jour sur 30 jours avec ses valeurs en tableau.
- **Relevé** : dans la relecture de la maison de 5 minutes qui existe déjà (`replaceSnapshot`). Un relevé par tranche de 5 minutes ; capteur indisponible ou unité changée : pas de relevé.
- **Arrêter** (l'historique reste) ou **effacer** (définitif, confirmé) ; **durée de garde** de 7 à 730 jours, 90 par défaut ; nombre de relevés et place sur le disque affichés.
- Six classes de capteurs de plus gardées dans la copie de la maison (PM10, PM1, COV, niveau sonore, pression) pour qu'elles puissent être choisies. L'espace des proches ne change pas.
- Actions `home.sensor.track`, `home.sensor.stop`, `home.history.retention`, interdites aux agents.

## Migration

`202612241458_maison_historique_capteurs.sql` : deux tables nouvelles et une colonne (`home_settings.sensor_history_days`, 90). À appliquer au prochain déploiement, par Alex.

## Tests

- Unitaires : `tests/unit/maison-historique.test.ts` (3).
- Intégration : `tests/integration/maison-historique.integration.ts` (8 : rien sans choix, refus de ce qui n'est pas de l'ambiance, une fois par tranche, trous, unité changée, jour de Bruxelles, durée de garde, arrêt, effacement, événements sans contenu, plafond).
- Bout en bout : `tests/e2e/lot-09.spec.ts` (choisir, courbe, accessibilité, durée, arrêter, effacer).

## Limites

- Aucun vrai capteur ni vrai Home Assistant : maison fictive. Les classes PM10, PM1, COV, niveau sonore et pression sont celles de la documentation de Home Assistant, non vues sur un appareil.
- Pas de courbe heure par heure (moyenne du jour seulement) ; pas de radon ; l'historique ne reprend rien d'avant le choix.
- La place sur le disque annoncée dans l'ADR est une estimation.

## Reste à faire (lot C)

Courbe sur 24 heures, catalogue indicatif d'appareils, rapprochement sommeil / chambre dans la zone santé (coupé par défaut), rapports locaux, rappels neutres.
