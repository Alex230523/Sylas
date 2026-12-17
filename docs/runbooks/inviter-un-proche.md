# Inviter un proche

Quand : chaque fois qu'Alex ouvre SYLAS à un proche (cinq au plus). Décision : [ADR 0046](../decisions/0046-membres-et-espaces-partages.md).

SYLAS n'est joignable que par Tailscale. Un proche a donc besoin de deux choses : une place dans le réseau Tailscale d'Alex, et un lien d'invitation SYLAS. L'offre gratuite de Tailscale couvre six utilisateurs : Alex et cinq proches. Rien n'est payant.

## 1. Inviter le proche dans Tailscale

1. Console Tailscale (admin) → **Users** → **Invite users** → l'adresse mail du proche.
2. Le proche installe Tailscale sur son téléphone ou son ordinateur et accepte l'invitation.
3. **Access controls** : limiter le proche au seul serveur de SYLAS. Exemple, à adapter au nom de la machine :

```json
{ "action": "accept", "src": ["proche@example.test"], "dst": ["tag:sylas:443"] }
```

Un proche ne doit voir ni le Mac, ni le NAS, ni les autres appareils d'Alex.

## 2. Créer le lien SYLAS

1. SYLAS → **Réglages › Proches** (Face ID demandé si la connexion date de plus de 30 minutes).
2. Prénom du proche, puis les espaces à lui ouvrir : **Fermé**, **Lecture** ou **Lecture et écriture** (le Calendrier et la Bucket list sont en lecture seule). La Wishlist en écriture permet au proche de dire « Je l'offre » : les autres proches le voient, toi jamais.
3. **Créer le lien d'invitation** → **Copier le lien**, puis l'envoyer au proche par message. Le lien n'est **plus jamais affiché** : s'il est perdu, annuler l'invitation et en créer une autre.

Le lien vaut sept jours et sert une seule fois.

## 3. Côté proche

1. Tailscale allumé, ouvrir le lien.
2. Prénom, email, mot de passe (12 caractères au moins) → **Créer mon compte**.
3. Page **Sécurité** : ajouter une passkey (Face ID), puis activer le code TOTP et garder les 10 codes de récupération. Ses espaces s'ouvrent ensuite.

## 4. Changer ou retirer un accès

- Réglages › Proches → changer les espaces → **Enregistrer les espaces**.
- **Retirer l'accès** supprime le compte du proche, ses sessions et ses passkeys. Le retirer aussi de Tailscale (console → **Users** → **Remove**).

## Si ça coince

- « Ce lien d'invitation ne vaut plus » : il a servi, a été annulé ou a plus de sept jours. En créer un autre.
- « Cinq proches au plus » : les invitations en cours comptent. Annuler une invitation libère sa place.
- Le proche n'atteint pas SYLAS : Tailscale éteint, ou règle d'accès trop stricte.
