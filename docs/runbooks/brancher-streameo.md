# Brancher Streameo

Quand : quand Streameo sait envoyer ses lectures (contrat Streameo v1), puis pour changer de jeton. Décision : [ADR 0035](../decisions/0035-maison-et-streameo.md). Contrat : [packages/contrat-sylas/STREAMEO.md](../../packages/contrat-sylas/STREAMEO.md).

Streameo **envoie** à SYLAS ses événements de lecture (lancé, en cours, pause, arrêté, fini). SYLAS en tire la reprise, l'historique par profil, les films vus du Hall of Fame et la « soirée Streameo » (lumières tamisées). Le jeton de Streameo ne permet que d'envoyer : il ne lit rien dans SYLAS.

## 1. Préparer Streameo

Donner à l'agent de code de Streameo le **prompt** de la fin de `packages/contrat-sylas/STREAMEO.md`. Streameo gagne un réglage « SYLAS » (adresse et jeton) et une file d'envoi.

## 2. Le jeton

1. SYLAS › **Réglages › Raccourcis et jetons** › nom « Streameo », portée **Streameo (lectures envoyées par Streameo)** › Créer un jeton.
2. Le copier tout de suite (il ne s'affiche qu'une fois) dans Bitwarden (élément « SYLAS — jeton Streameo »), puis dans le réglage « SYLAS » de Streameo, avec l'adresse `https://<SYLAS_DOMAIN>`.

## 3. L'adresse de Streameo

SYLAS › **Réglages › Streameo** › l'adresse où Streameo s'ouvre (par exemple `https://<SYLAS_DOMAIN>:8050`). Les liens « Reprendre » de SYLAS ne sont gardés que s'ils mènent là.

## 4. Vérifier

1. Lancer une vidéo sur Streameo une minute, puis la mettre en pause.
2. SYLAS › **Streameo** : elle est dans « Reprendre », avec le bon pourcentage. Réglages › Raccourcis et jetons : le jeton « Streameo » a une date de dernière utilisation.
3. Le soir, avec une scène choisie dans Réglages › Maison : lancer un film ; les lumières se tamisent dans la minute.

## Changer de jeton, couper

- Créer un nouveau jeton, le mettre dans Streameo, puis **Révoquer** l'ancien dans SYLAS.
- Couper sans rien supprimer : révoquer le jeton (Streameo garde ses lectures en file et les renverra au prochain jeton, si elles ont moins de 30 jours).
- Oublier une lecture dans SYLAS : page Streameo › « Oublier ».

## Si ça ne marche pas

| Symptôme dans Streameo                  | Cause et remède                                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 401                                     | Jeton révoqué, mal copié ou d'une autre portée : en créer un de portée « Streameo »             |
| 400 « envoi hors contrat Streameo (…) » | Bug de Streameo : le champ en cause est nommé ; corriger Streameo (`streameo.ts` fait foi)      |
| 429                                     | Plus de 120 envois par minute : Streameo envoie trop souvent (« progress » une fois par minute) |
| Rien dans « Reprendre »                 | Moins d'une minute vue, ou déjà à plus de 95 % : c'est voulu                                    |
| Les lumières ne bougent pas             | Pas de scène choisie, pas le soir (17 h à 5 h), ou Home Assistant débranché (Réglages › Maison) |
