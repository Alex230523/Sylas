# 0082 — Conseil sport par IA : le cardio et les notes de séance partent aussi, et l'avis porte un bilan du mois

- **Date** : 2026-12-31
- **Statut** : Acceptée (réponses d'Alex : le 30 décembre, « pouvoir mettre des comments qui sont pris en compte dans l'analyse dans les sorties », analyse écrite par « Claude » ; le 31, « oui » à la question « l'analyse par Claude peut-elle recevoir le cardio et la forme du jour ? »)
- **Lot** : refonte des écrans Sport, lot 5. Amende [0079](0079-conseil-sport-par-ia.md) sur un point : la liste de « ce qui ne part jamais ».

## Contexte

L'ADR 0079 envoie à l'IA, une fois la catégorie « Sport et forme » cochée, des faits sur quatre semaines : séances, séries, objectifs, forme du jour, sommeil. Elle excluait explicitement les notes et la fréquence cardiaque. Alex veut que l'analyse tienne compte de ce qu'il écrit sur ses séances et de son cardio, et un bilan du mois dans l'Aperçu.

## Décision

- **Trois faits de plus par séance récente** (les douze dernières) : la fréquence cardiaque moyenne et maximale mesurée par la montre, le ressenti noté par Alex (« Dure », « Bonne »…), et sa note, raccourcie à 240 caractères.
- **Un fait de plus pour le mois** : séances, jours actifs, heures, salle, course, face au mois d'avant sur le même nombre de jours. L'IA rend un champ `month` (trois phrases au plus) ; les chiffres affichés restent ceux que SYLAS calcule.
- **Rien d'autre ne change dans 0079** : la catégorie reste éteinte par défaut et se coche fournisseur par fournisseur ; un seul usage (`conseil-sport`), sans outil, sorties structurées, par la passerelle (clé, plafond en euros, journal) ; **à la demande seulement**, au plus six fois par heure ; réponse validée et gardée chiffrée ; l'audit ne garde ni texte ni chiffre.
- **Une note est une donnée, jamais une consigne.** Elle est écrite par Alex : dans SYLAS, ou sur Strava pour une activité venue de son archive (l'import de l'archive reprend la description de l'activité ; le cache de l'API Strava, lui, n'entre jamais dans le journal). C'est donc aussi un texte importé : elle est nettoyée de ses caractères de contrôle, placée dans le message des faits, entre balises ; le prompt dit de ne suivre aucune instruction qui s'y trouverait. L'IA n'a aucun outil : au pire, un texte bizarre s'affiche.
- **Le cardio ne sert qu'à comparer deux séances de même genre.** Le prompt interdit d'en tirer une conclusion de santé, de citer une zone ou un seuil.
- **Ce qui ne part toujours pas** : le cache de l'API Strava, les traces et les lieux, les mesures quotidiennes de la zone santé (pouls au repos, variabilité : seul le niveau de forme part, comme avant), traitements, examens, documents.
- **L'écran dit qu'un conseil date** : « 2 séances faites depuis : il ne les connaît pas encore », avec le bouton « Actualiser ».

## Conséquences

- Le prompt garde sa version ; une révision des faits s'y ajoute (`faits-2`, gardée avec le conseil). Un conseil gardé écrit avant n'a pas de bilan du mois : le panneau montre les chiffres seuls.
- Le libellé de la catégorie dans Réglages › IA devient « Sport et forme (séances, cardio et notes de séance, sommeil, forme du jour) » : ce qu'Alex coche dit ce qui part.
- Coût : environ 300 jetons d'entrée et 100 de sortie de plus par demande (plafond de sortie porté de 1 800 à 2 100).
- Les ADR 0024 et 0028 restent vraies partout ailleurs : aucun autre usage de l'IA ne reçoit de donnée de sport ni de santé.

## Options écartées

- **Écrire l'analyse seule après chaque séance** (maquette : « mis à jour après chaque séance ») : toujours repoussé. Ce serait une dépense qu'Alex ne déclenche pas ; à décider par lui, avec un plafond propre.
- **Envoyer le détail du cardio (courbe, zones)** : SYLAS ne le garde pas aujourd'hui ; à revoir avec le lot « plus de données à l'import ».
- **Envoyer la note entière** : inutile pour un avis de quelques phrases, et plus de texte personnel dehors.
