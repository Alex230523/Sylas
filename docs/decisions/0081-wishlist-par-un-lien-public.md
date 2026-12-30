# 0081 — La wishlist partagée par un lien, sans compte : une seule adresse ouverte

- **Date** : 2026-12-30
- **Statut** : Acceptée (réponse d'Alex du 30 décembre 2026 à « Partage de la wishlist : pour qui ? » : « Lien pour n'importe qui »)
- **Lot** : refonte d'Inventaire, étape 8. Complète [0034](0034-inventaire.md) et le partage aux proches (lot 16).

## Contexte

Alex veut envoyer sa wishlist à des gens qui n'ont pas de compte SYLAS : ils voient les envies, cochent celle qu'ils prennent, les autres le voient, lui non. Or SYLAS n'est joignable que par Tailscale, et une règle d'Alex dit de ne jamais exposer le cockpit ni la base sur Internet.

## Décision

- **Un lien secret.** Alex crée un lien (un jeton de 256 bits dans l'adresse). SYLAS n'en garde que l'empreinte SHA-256 : le lien n'est montré qu'une fois. Dix liens actifs au plus ; un lien se retire.
- **Une seule adresse sans session** : `/api/w/<jeton>`. Elle ne lit que la wishlist ouverte (nom, prix, lien, priorité, catégories, description) et n'écrit que « pris ». Aucune autre route n'accepte ce jeton.
- **Une page sans script, qui ne charge rien** : un document HTML écrit à la main, style en ligne, formulaire simple. Aucun fichier de l'application n'a donc besoin d'être joignable de l'extérieur. En-têtes : CSP `default-src 'none'`, pas de cache, pas d'indexation, pas de référent.
- **Alex ne voit jamais ce qui est pris** : aucune page ni route d'Alex ne lit `wish_public_claims`. Il peut tout remettre à zéro, sans voir ni compter. L'événement du journal ne dit ni l'envie, ni le lien, ni le prénom.
- **Débit limité** par adresse IP (lecture et « je le prends »).
- **Rien n'est ouvert sur Internet par ce code.** Tant qu'Alex n'a rien fait, le lien ne s'ouvre que sur son réseau Tailscale. L'ouverture est un geste d'Alex, hors du dépôt (`docs/runbooks/ouvrir-la-wishlist.md`) : Tailscale Funnel sur un **port à part** (8443), devant un relais qui ne laisse passer **que** `/api/w/*`. Le cockpit (port 443) reste réservé au tailnet.
- Créer, retirer un lien et remettre à zéro sont **interdits aux agents**.

## Conséquences

- Qui a le lien voit toute la wishlist ouverte, descriptions comprises : le lien se donne aux personnes concernées, et se retire.
- Un visiteur ne peut pas « rendre » une envie cochée par erreur : il prévient Alex, qui remet tout à zéro (il ne peut pas en décocher une seule, puisqu'il ne les voit pas).
- Une envie prise par un lien retiré reste prise : le cadeau est peut-être acheté.
- Les proches (lot 16) voient aussi ce qu'un visiteur a pris (`sylas_shared_wishlist`, recréée).
- Le relais et Funnel n'ont pas pu être essayés ici : le runbook le dit, avec la vérification à faire.

## Alternatives écartées

- **Ouvrir tout SYLAS par Funnel** : contraire à la règle d'Alex ; la page de connexion serait sur Internet.
- **Une page Next.js ordinaire** : elle a besoin des fichiers `/_next/…`, donc d'ouvrir plus qu'une adresse.
- **Exporter la wishlist vers un service public** (Notion, page statique hébergée ailleurs) : les « pris » n'y reviendraient pas, ou par un second système.
- **Un compte par invité** : c'est ce qu'Alex ne veut pas.
