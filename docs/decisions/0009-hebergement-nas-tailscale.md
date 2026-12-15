# 0009 — Hébergement sur le NAS, accès uniquement par Tailscale

- **Date** : 2026-10-31
- **Statut** : Remplacée en partie par [0043](0043-profils-de-deploiement.md) le 2026-12-15 (le NAS devient un profil parmi d'autres ; Tailscale et « aucun port ouvert » tiennent toujours)
- **Lot** : 00

## Contexte

Budget de 10 à 30 € par mois ; données de toute une vie ; accès depuis la maison, un café, la 4G ou l'étranger ; un NAS UGREEN (DXP4800 Plus conseillé) chez Alex ; en 2024, une alerte non confirmée a visé un certificat partagé par les NAS UGREEN.

## Décision

- Tout tourne en **Docker Compose** sur le NAS (`deploy/compose.yaml`) : `db`, `migrate`, `web`, `worker`, `backup`, `tailscale`, `caddy`, `uptime-kuma`.
- **Aucun port ouvert** sur la box ni publié par Docker. **Tailscale** est la seule porte (conteneur dédié, mode noyau pour voir la vraie adresse des appareils).
- **Caddy** écoute dans le réseau du conteneur Tailscale, termine HTTPS avec le certificat `*.ts.net` délivré par Tailscale et relaie vers `web:3000`.
- Images construites sur le NAS depuis le dépôt (`Dockerfile` : cibles `web` et `worker`), **versions épinglées** pour toutes les images tierces, mises à jour proposées par Dependabot et appliquées lors du rituel mensuel.
- Données dans `SYLAS_DATA_PATH`, sur un dossier chiffré du NAS.
- Conteneurs applicatifs sous l'utilisateur `node`, sans privilèges (`cap_drop: ALL`, `no-new-privileges`).

## Conséquences

- Sans l'app Tailscale (l'ordinateur d'un ami), pas d'accès : c'est voulu.
- L'app Claude sur iPhone ne peut pas joindre SYLAS tant qu'il reste fermé à Internet ; le chat passera par la PWA (lot 2).
- Le NAS doit rester allumé, sur onduleur ; une panne du NAS = SYLAS indisponible jusqu'à restauration ([runbook changer de NAS](../runbooks/changer-de-nas.md)).
- Construire les images sur le NAS demande quelques minutes et de la mémoire (8 Go suffisent).

## Alternatives écartées

- Hébergement cloud (VPS) : données hors de chez Alex, coût mensuel, surface d'attaque Internet.
- Exposition HTTPS publique + authentification : la moindre faille serait exploitable depuis Internet.
- `tailscale serve` sans Caddy : possible, mais Caddy garde les en-têtes de sécurité, les journaux d'accès et servira les autres services du NAS (Uptime Kuma, plus tard Immich, Paperless, Actual) sous le même domaine.
