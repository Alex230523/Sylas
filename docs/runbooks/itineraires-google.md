# Brancher les itinéraires Google

Quand : une fois. Décision : [ADR 0086](../decisions/0086-itineraires-google-avec-quota.md).

SYLAS peut demander à Google la durée d'un trajet entre deux de tes lieux fréquents. Rien ne part tant que la clé n'est pas branchée. Ensuite, seules les deux adresses d'un trajet que tu demandes partent.

## 1. Créer la clé chez Google

1. Ouvrir la console Google Cloud, créer un projet (par exemple « SYLAS »).
2. Activer un compte de facturation : Google demande une carte, même pour rester sous le palier gratuit.
3. Dans « API et services », activer **Routes API** (et seulement elle).
4. Dans « Identifiants », créer une **clé API**. La restreindre : « Restrictions relatives aux API » → **Routes API** uniquement.
5. Garder la clé dans Bitwarden (« SYLAS — Google Routes »). Ne la colle nulle part ailleurs, ni dans une conversation.

Garde-fou en plus, conseillé : dans « Quotas » de Routes API, limiter les requêtes par jour (par exemple 50), et créer une alerte de budget à 1 €.

## 2. Brancher dans SYLAS

1. **Agenda › Trajets et lieux** → panneau **Itinéraires Google** → **Brancher Google**.
2. Coller la clé ; laisser **300 appels par mois** (9 000 au plus).
3. **Brancher** : SYLAS essaie la clé une fois, entre deux lieux publics de Bruxelles. L'essai compte pour un appel.

## 3. Demander une estimation

1. Donner une **adresse** aux lieux concernés (bouton « Modifier » du lieu).
2. Dans le panneau : **De**, **Vers**, **Moyen** → **Demander à Google**.
3. L'estimation s'affiche avec sa date. Elle est gardée trente jours ; la redemander plus tôt ne coûte aucun appel.

Le panneau dit combien d'appels sont partis ce mois-ci. Au quota, SYLAS n'appelle plus Google jusqu'au mois suivant.

## Débrancher

Bouton **Débrancher Google** : la clé est effacée de SYLAS. Pense à la supprimer aussi dans la console Google.

## Si ça ne marche pas

- « Google refuse cette clé » : la clé n'est pas active, Routes API n'est pas activée, ou la facturation manque.
- « Google ne trouve aucun itinéraire » : adresse incomplète (ajoute le code postal et la ville), ou aucun transport entre les deux.
- « Quota du mois atteint » : attendre le mois suivant, ou rebrancher la clé avec un quota plus haut.
