# 0060 — Santé : rapprocher les nuits et l'air de la chambre, sur place et sans rien stocker

- **Date** : 2026-12-24
- **Statut** : Acceptée (demande d'Alex : cahier des charges « Santé, Sport et objets connectés » du 23 décembre 2026, sections 5.6 et 7.1)
- **Lot** : hors lot

## Contexte

SYLAS garde les nuits d'Alex (chiffrées, [ADR 0028](0028-sport-apple-sante-et-strava.md)) et, depuis l'[ADR 0059](0059-historique-des-capteurs.md), l'historique des capteurs d'ambiance qu'il choisit. Alex veut voir, pour une nuit, ce que la chambre a mesuré pendant qu'il dormait. Deux risques : une donnée de santé qui déborde dans la page Maison (que des proches peuvent voir), et un tableau qui laisse croire qu'une chose en cause une autre.

## Décision

**Le rapprochement est un choix d'Alex, coupé par défaut, calculé à l'ouverture de Santé › Mesures et jamais stocké.**

- **Sens unique** : la zone santé lit les relevés de la Maison ; la Maison ne sait rien des nuits. `windowStats` (Maison) reçoit des instants, sans savoir ce qu'ils représentent. Rien n'apparaît dans la page Maison, dans l'espace d'un proche, dans une notification, un briefing ou un outil d'agent.
- **Consentement** : une ligne (`health_sleep_environment`) garde « activé ou non » et les capteurs désignés (6 au plus, seulement des capteurs déjà historisés). Coupé, aucun relevé n'est lu. Action `health.sleep_environment.save` : zone santé, connexion récente, interdite aux agents.
- **Fenêtre** : du coucher au réveil **donnés par Apple Santé**. Une nuit sans ces deux heures, à la fenêtre inversée ou de plus de 16 heures, est écartée et comptée : ses heures ne sont pas inventées.
- **Couverture** : un capteur n'est montré pour une nuit que s'il a au moins la moitié des relevés attendus (un toutes les 5 minutes). Le tableau dit le nombre de relevés sur le nombre attendu.
- **Description, pas explication** : par nuit, la durée de sommeil et, par capteur, la moyenne et l'étendue. Pas de coefficient, pas de seuil, pas de conseil, pas de couleur. La page écrit que ces valeurs côte à côte ne disent pas qu'une chose en cause une autre.
- **Rien n'est stocké** du rapprochement : pas de table de résultats, rien dans les événements au-delà de « réglage changé ».

## Conséquences

- La page Santé › Mesures fait une requête de plus quand le rapprochement est activé ; coupé, aucune.
- Sans Health Auto Export réglé pour envoyer le coucher et le réveil, aucune nuit n'est rapprochée : la page le dit.
- Une comparaison entre groupes de nuits (les plus fraîches face aux plus chaudes, par exemple) n'est pas faite : elle demande un nombre minimal de nuits et une formulation qui ne suggère pas de cause. À décider à part.

## Alternatives écartées

- **Stocker le rapprochement** : une donnée dérivée de la santé de plus à chiffrer, à purger et à recalculer quand une nuit est corrigée.
- **Le montrer dans la page Maison** : des proches la voient ; les heures de coucher d'Alex s'y liraient en creux.
- **Estimer la fenêtre de nuit** (22 h – 7 h) quand Apple Santé ne la donne pas : une heure inventée.
- **Un coefficient de corrélation** : sur quelques dizaines de nuits, il suggère plus qu'il ne montre.
