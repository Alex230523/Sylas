# 0043 — Profils de déploiement : SYLAS sans NAS d'abord, le NAS ensuite

- **Date** : 2026-12-15
- **Statut** : Acceptée (mise en œuvre au lot 14)
- **Lot** : 13 (décision), 14 (mise en œuvre)
- **Remplace en partie** : [0009](0009-hebergement-nas-tailscale.md) (le NAS comme seul hébergement ; Tailscale et « aucun port ouvert » tiennent toujours)
- **Complète** : [0010](0010-sauvegardes.md) (cible des sauvegardes hors site)

## Contexte

SYLAS a été construit pour un NAS qu'Alex ne possède pas encore (Masterplan 2.0, §5). Il doit tourner dès maintenant, sans ordinateur allumé en permanence, pour 10 € par mois au plus, IA comprise, puis passer sur le NAS sans réécriture. Le Mac d'Alex est un portable : il s'arrête quand l'écran se ferme.

## Décision

Un seul fichier Compose de base et une surcharge par profil ; les mêmes images Docker partout.

| Profil      | Où                                          | Usage                                                   |
| ----------- | ------------------------------------------- | ------------------------------------------------------- |
| Development | Le Mac d'Alex                               | Développement, faux services                            |
| Local       | Le Mac d'Alex                               | Recettes du lot 14 avec les vrais comptes (0 €)         |
| Cloud-lite  | Serveur européen (Hetzner CX23, 7,25 € TTC) | Usage de tous les jours et proches, en attendant le NAS |
| NAS-full    | Futur NAS                                   | Tout, Immich, Paperless et Home Assistant compris       |

- **Hybride** = cloud-lite pour le cœur, NAS pour ce qui est lourd ou doit voir la maison, reliés par Tailscale.
- **Accès** : toujours par Tailscale, aucun port public ; le nom Tailscale de SYLAS reste « sylas » d'un hôte à l'autre, pour que les passkeys et les adresses de retour OAuth suivent.
- **Sauvegardes hors site** : restic chiffré vers le Google Drive d'Alex par rclone (choix d'Alex du 15/12/2026) ; la Storage Box reste possible si le budget monte.
- **Changer d'hôte** : sauvegarde, restauration sur l'hôte neuf, essai, bascule ; l'ancien hôte reste allumé un mois.

## Conséquences

- Budget : 7,25 € de serveur + 2,50 € d'IA = 9,75 € par mois ; Immich, Paperless et Home Assistant attendent le NAS (mémoire et accès au réseau de la maison).
- Les runbooks parlent d'« hôte » et plus seulement du NAS ; `installer-sur-un-serveur.md` s'ajoute au lot 14.
- À surveiller : quota du Google Drive, renouvellement du jeton rclone, disponibilité de l'offre Hetzner.

## Alternatives écartées

- **Storage Box en plus du serveur** : 11,12 € par mois avant l'IA, au-dessus du plafond.
- **Oracle Always Free** : gratuit, mais une instance jugée oisive peut être reprise ; essai possible, pas maison.
- **Le Mac seul** : rien ne tourne quand il dort, contraire au Masterplan (§5).
