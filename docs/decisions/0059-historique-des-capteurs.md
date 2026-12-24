# 0059 — Maison : l'historique des capteurs d'ambiance qu'Alex choisit

- **Date** : 2026-12-24
- **Statut** : Acceptée (demande d'Alex : cahier des charges « Santé, Sport et objets connectés » du 23 décembre 2026, lot C)
- **Lot** : hors lot

## Contexte

SYLAS ne garde de la maison que l'état du moment (`home_entities`, relu toutes les 5 minutes, [ADR 0035](0035-maison-et-streameo.md)). Le cahier des charges de la Maison disait « pas d'historique des capteurs : Home Assistant les montre déjà ». Alex veut maintenant suivre dans SYLAS l'air et l'ambiance de quelques pièces (chambre, bureau, coin sport) : température, humidité, CO₂, particules. Plus tard, et seulement dans la zone santé, ces séries pourront être rapprochées de ses nuits.

## Décision

**SYLAS historise les seuls capteurs d'ambiance qu'Alex choisit, à partir du relevé de 5 minutes qui existe déjà.**

- **Ce qui peut être suivi** (`AMBIENT_CLASSES`) : température, humidité, CO₂, PM1, PM2,5, PM10, composés organiques volatils, lumière, niveau sonore (un nombre de décibels, pas un enregistrement), pression. **Jamais** une présence, une position, une caméra, une serrure, une alarme ni un détecteur d'ouverture ou de mouvement : ils ne sont pas proposés et le serveur les refuse.
- **Le choix a sa table** (`home_sensor_tracking`) : il survit à un capteur qui disparaît un moment de Home Assistant, et un capteur arrêté ne reprend jamais seul. 20 capteurs au plus.
- **Un relevé par tranche de 5 minutes** (`home_sensor_readings`) : relire la maison deux fois ne double rien. Un capteur « indisponible » ou « inconnu » ne donne **aucun** relevé : un trou dans la courbe, jamais un zéro ni la dernière valeur recopiée.
- **L'unité est celle du jour du choix.** Si le capteur en change, plus rien n'est relevé : SYLAS ne convertit pas. Il faut effacer l'historique pour le suivre dans la nouvelle unité.
- **Durée de garde** réglable de 7 à 730 jours (90 par défaut) ; ce qui est plus vieux s'efface au relevé suivant. Les moyennes par jour (jour de Bruxelles) sont calculées à la lecture, rien d'agrégé n'est stocké. La page dit le nombre de relevés et la place occupée.
- **Arrêter** garde l'historique (qui s'efface à son âge) ; **effacer** le supprime tout de suite, avec une ligne d'audit sans contenu.
- **Aucun seuil, aucune alerte, aucun avis** : des valeurs et des courbes. Une référence sanitaire ne sera ajoutée qu'avec son organisme, son unité et sa durée d'exposition.
- **Proches** : aucun accord au rôle `sylas_member` sur ces deux tables ; leur espace Maison ne change pas.
- **Agents** : choisir, arrêter, effacer et régler la durée sont interdits aux agents.
- **Événement** `home.sensor_history_changed` (ce qui a changé), jamais un nom de capteur, une pièce ni une valeur.

## Conséquences

- 288 relevés par capteur et par jour : 10 capteurs gardés 90 jours font environ 260 000 lignes, de l'ordre de 20 Mo index compris (estimation, à lire sur la page une fois en service).
- L'historique commence au jour du choix : rien n'est repris de Home Assistant.
- Le radon (Airthings) n'a pas de classe d'appareil standard dans Home Assistant : il n'est pas proposé tant qu'un vrai capteur n'a pas montré ce que son intégration expose.
- Le rapprochement avec le sommeil n'est pas fait ici : il se fera dans la zone santé, coupé par défaut, sans rien montrer dans la page Maison.

## Alternatives écartées

- **Lire l'API d'historique de Home Assistant** à la demande : dépend de l'enregistreur de Home Assistant et de sa propre durée de garde ; la page ne s'afficherait plus sans lui.
- **Historiser tous les capteurs** : du volume pour rien, et des séries (mouvement, ouvertures) qui disent quand la maison est vide.
- **Une colonne « suivi » sur `home_entities`** : la ligne est supprimée quand l'appareil disparaît de Home Assistant, le choix d'Alex avec.
- **Convertir une unité qui change** : une série mêlant deux unités sans le dire.
