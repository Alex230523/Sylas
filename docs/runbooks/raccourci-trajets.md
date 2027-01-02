# Raccourcis « je pars » et « j'arrive » (trajets mesurés)

Quand : une fois par lieu fréquent. Décision : [ADR 0085](../decisions/0085-trajets-et-lieux-dans-agenda.md).

L'iPhone prévient SYLAS quand Alex quitte un lieu et quand il y arrive. Un départ d'un lieu puis une arrivée dans un autre font un **trajet mesuré** dans **Agenda › Trajets et lieux**. Une fois réglé, il n'y a plus rien à faire : ni ouvrir une app, ni confirmer.

L'iPhone doit être sur Tailscale (VPN à la demande) pour joindre SYLAS. SYLAS ne reçoit que le nom du lieu, jamais la position.

## 1. Créer les lieux

SYLAS → **Agenda › Trajets et lieux** → **+ Ajouter un lieu** : un nom court (`Domicile`, `Bureau`, `Salle`), un genre. Le nom sert dans le Raccourci.

## 2. Créer un jeton « Trajets »

1. SYLAS → **Réglages › Raccourcis iOS** (connexion récente demandée).
2. Nom de l'appareil : `iPhone d'Alex (trajets)` ; Portée : **Trajets** → **Créer un jeton**.
3. Copier le jeton dans Bitwarden (« SYLAS — Trajets »), puis **J'ai copié le jeton**.

Ce jeton ne permet **que** de signaler un départ ou une arrivée. Il ne lit rien.

## 3. Deux automatisations par lieu

App **Raccourcis** → onglet **Automatisation** → **+** :

1. **Arrivée** → **Lieu** : l'adresse du lieu ; choisir **Exécuter immédiatement**, et couper « Notifier à l'exécution ».
2. **Nouvelle automatisation vide**, puis l'action **Obtenir le contenu de l'URL** :
   - URL : l'adresse affichée dans **Agenda › Trajets et lieux › Mesure automatique** (`https://sylas.<tailnet>.ts.net/api/capture/trajets`) ;
   - Méthode : **POST** ;
   - En-têtes : `Authorization` = `Bearer ` suivi du jeton ;
   - Corps de la requête : **JSON**, champ `lieu` = le nom du lieu dans SYLAS, champ `sens` = `arrivee`.
3. Refaire la même avec **Départ** et `sens` = `depart`.

Astuce : créer un seul Raccourci « Signal SYLAS » qui reçoit `lieu` et `sens`, et l'appeler depuis chaque automatisation ; le jeton n'est alors écrit qu'une fois.

## Vérifier

Quitter un lieu, arriver dans un autre : le trajet apparaît dans **Derniers trajets** avec sa durée. Choisir le moyen de transport sur la ligne. Après trois trajets, **Durées apprises** donne la durée habituelle.

## Si rien n'arrive

- **401** : jeton révoqué ou d'une autre portée.
- **404** : le champ `lieu` ne correspond à aucun lieu de SYLAS (les majuscules et les accents ne comptent pas).
- Pas de trajet malgré deux signaux : le départ a manqué (pas de réseau en sortant), ou plus de quatre heures séparent les deux.
