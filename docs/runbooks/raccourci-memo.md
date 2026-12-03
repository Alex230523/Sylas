# Raccourci « Mémo pour SYLAS »

Quand : une fois, au lot 7. Décision : [ADR 0032](../decisions/0032-notes-blocs-et-recherche-locale.md).

Après une réunion, Alex dicte ce qu'il en retient. L'iPhone **transcrit** (dictée d'Apple) et envoie le **texte** à SYLAS : l'audio ne quitte pas le téléphone. SYLAS range le mémo dans une note, rattachée à la réunion en cours ou finie depuis moins de deux heures (agenda), puis Claude en rédige le compte rendu et les décisions dans les minutes qui suivent ; les tâches à faire sont **proposées** dans l'Assistant.

L'iPhone doit être sur Tailscale (VPN à la demande) pour joindre SYLAS.

## 1. Créer un jeton « Notes »

1. SYLAS → **Réglages › Raccourcis iOS** (connexion récente demandée).
2. Nom de l'appareil : `iPhone d'Alex (mémos)` ; Portée : **Notes (mémo vocal après une réunion)** → **Créer un jeton**.
3. Copier le jeton dans Bitwarden (« SYLAS — Mémo »), puis **J'ai copié le jeton**.

Ce jeton ne permet **que** de déposer un mémo : il ne lit aucune note.

## 2. Créer le Raccourci

App **Raccourcis** → **+** → nommer le raccourci **Mémo pour SYLAS** :

1. **Dicter le texte** : langue **Français (Belgique)**, arrêt **Après une pause** (ou **Au toucher** pour les longs mémos).
2. **Obtenir le contenu de l'URL** :
   - URL : l'adresse donnée dans **Réglages › Notes** (`https://sylas.<tailnet>.ts.net/api/capture/note`) ;
   - Méthode : **POST** ;
   - En-têtes : `Authorization` = `Bearer ` suivi du jeton ;
   - Corps de la requête : **JSON**, champ `texte` = **Texte dicté**. Facultatif : un champ `titre` (sinon « Mémo — <réunion> », ou « Mémo vocal du … »).
3. **Obtenir la valeur du dictionnaire** : clé `message`.
4. **Afficher la notification** : la valeur obtenue.

## 3. Vérifier

- « Dis Siri, mémo pour SYLAS », dicter deux phrases. La notification dit « Mémo rangé avec « <réunion> ». Compte rendu dans quelques minutes. »
- **Notes** : la note du mémo, avec « Mémo vocal : compte rendu en cours de rédaction ».
- Cinq minutes plus tard (règle « Compte rendu de réunion ») : le compte rendu et les décisions sous le mémo ; les tâches dans **Assistant › À valider**.

## À savoir

- Sans clé Claude (Réglages › IA) ou budget atteint, le mémo attend ; le compte rendu se fait dès que Claude est de nouveau disponible.
- Après cinq essais ratés, la note affiche « Le compte rendu n'a pas pu être rédigé » et un bouton **Refaire le compte rendu**. Le texte dicté n'est jamais perdu.
- 20 mémos par minute au plus ; un mémo de plus de 256 Ko est refusé.
- Jeton perdu ou iPhone perdu : le révoquer dans Réglages › Raccourcis iOS ([Téléphone perdu](telephone-perdu.md)).
