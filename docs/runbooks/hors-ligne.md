# Hors ligne : vérifier et dépanner

Lot 19, [ADR 0049](../decisions/0049-hors-ligne-v1.md). SYLAS garde sur chaque appareil une copie chiffrée des tâches, de l'agenda (30 jours) et des notes récentes. Sans réseau, toute adresse de SYLAS ouvre la page **Hors ligne**.

## Vérifier sur l'iPhone (5 minutes)

1. En ligne (Tailscale allumé), ouvrir SYLAS depuis l'écran d'accueil, puis **Copie hors ligne** en bas du menu. La page affiche « Dernière synchro : … » et tes tâches.
2. Passer en mode Avion, fermer SYLAS, le rouvrir. La page Hors ligne s'affiche, avec « Sans réseau ».
3. Cocher une tâche, en ajouter une, écrire une note : « 3 modifications en attente ».
4. Couper le mode Avion. Quelques secondes plus tard : « Rien en attente ». Vérifier sur le Mac que la tâche est faite et que la note existe.

## Si la page ne s'ouvre pas sans réseau

- Elle doit avoir été préparée **en ligne** : ouvrir SYLAS une fois, attendre quelques secondes. Le service worker reprend la page toutes les 6 heures et après chaque mise à jour de SYLAS visitée en ligne.
- Le hors-ligne demande l'adresse Tailscale en **https** (`…ts.net`). Sur une adresse `http://` du réseau local, le navigateur refuse de chiffrer : la page le dit.
- Safari peut effacer les données d'une application peu ouverte : rouvrir SYLAS en ligne refait la copie.

## Si une modification reste « en attente »

- « Ta session a expiré » : se reconnecter, puis **Synchroniser maintenant**.
- « Serveur injoignable » : Tailscale est allumé mais SYLAS ne répond pas (Mac en veille, serveur arrêté). Rien n'est perdu : tout part à la prochaine synchro.
- **À trancher** : la tâche a changé ailleurs. « Garder la version du serveur » abandonne ta modification ; « Réappliquer ma modification » l'envoie de nouveau, sur la version actuelle.
- **Refusé par le serveur** : l'élément n'existe plus (tâche supprimée ailleurs) ou les données étaient invalides. Le message dit lequel.

## Effacer la copie d'un appareil

Se déconnecter (Réglages › Sécurité, ou ⌘K › Se déconnecter) : ce qui attend part si le réseau le permet, puis la copie et sa clé sont effacées. Un appareil perdu : suivre le [runbook téléphone perdu](telephone-perdu.md) ; la copie y est chiffrée, mais un appareil déverrouillé la montre.

## Côté serveur

- Les opérations reçues sont dans `offline_operations` (identifiant, action, issue, élément touché ; jamais leur contenu), gardées 90 jours.
- Une opération déjà reçue rend la même réponse sans rien refaire : renvoyer est toujours sans danger.
