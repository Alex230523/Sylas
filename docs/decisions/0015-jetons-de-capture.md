# 0015 — Jetons de capture pour les Raccourcis iOS

- **Date** : 2026-11-01
- **Statut** : Acceptée ; complétée par [0047](0047-passerelle-des-agents.md) le 2026-12-15 (identités d'agents)
- **Lot** : 01

## Contexte

« Dis Siri, note dans SYLAS… » et la feuille de partage d'iOS passent par l'app Raccourcis, qui envoie une requête HTTP. Un Raccourci ne peut ni ouvrir une session Better Auth (passkey + TOTP) ni envoyer l'en-tête Origin exigé par les routes de SYLAS. Il lui faut donc un autre moyen de prouver qu'il vient d'Alex.

## Décision

- Un **jeton de capture** (`sylas_cap_` + 32 octets aléatoires) est créé dans Réglages › Raccourcis iOS, avec une **connexion récente** ; il n'est affiché qu'une fois. La base n'en garde que l'empreinte SHA-256 et les 4 derniers caractères.
- Il n'ouvre qu'**une** route, `POST /api/capture`, qui ne fait **qu'ajouter une tâche « à trier »** (saisie rapide française). Il ne permet de rien lire ni rien modifier d'autre.
- 30 captures par minute au plus par jeton ; jeton révocable à tout moment ; création, révocation et dernière utilisation sont tracées (audit pour la création et la révocation).
- SYLAS reste joignable uniquement par Tailscale : le jeton seul ne suffit pas depuis Internet.

## Conséquences

- Un jeton volé permet au pire d'ajouter des tâches à trier (visibles, faciles à supprimer) ; il se révoque en un clic.
- La même entrée servira aux captures enrichies par l'IA au lot 2 (photo, tri automatique), sans changer le Raccourci.

## Alternatives écartées

- **Session longue durée sur l'iPhone** pour le Raccourci : un cookie de session donnerait accès à tout SYLAS.
- **Mot de passe partagé dans le Raccourci** : impossible à limiter à une seule action, impossible à révoquer sans tout changer.
- **Jeton chiffré réversible** : inutile, SYLAS n'a jamais besoin de le relire ; une empreinte suffit (rien à deviner avec 256 bits aléatoires).
