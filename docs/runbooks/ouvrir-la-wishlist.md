# Ouvrir la wishlist sur Internet (et la refermer)

Décision : [ADR 0081](../decisions/0081-wishlist-par-un-lien-public.md). À faire **une fois**, par Alex, sur le NAS (ou le Mac qui héberge SYLAS). Tant que ce n'est pas fait, un lien de wishlist ne s'ouvre que sur le réseau Tailscale.

> Ces étapes n'ont pas pu être essayées depuis l'atelier de développement : fais la vérification de la fin avant d'envoyer un lien.

## Ce qui sera ouvert

Une seule chose : `https://<ton-domaine>.ts.net:8443/api/w/<jeton>`. Le cockpit reste sur le port 443, réservé à tes appareils.

## 1. Autoriser Funnel

Dans la console Tailscale : Funnel doit être autorisé pour cet appareil (règle `funnel` dans les ACL, « nodeAttrs »). Voir la documentation de Tailscale Funnel.

## 2. Un relais qui ne laisse passer que la wishlist

Dans `deploy/Caddyfile`, ajouter ce bloc (il n'écoute que sur la machine elle-même) :

```caddyfile
# Wishlist par un lien (ADR 0081) : seul /api/w/* passe ; tout le reste répond 404.
http://127.0.0.1:8444 {
	bind 127.0.0.1
	@wishlist path /api/w/*
	handle @wishlist {
		reverse_proxy web:3000
	}
	handle {
		respond 404
	}
}
```

Puis `./relancer.sh`.

## 3. Ouvrir

Dans le conteneur Tailscale :

```bash
tailscale funnel --bg --https=8443 http://127.0.0.1:8444
tailscale funnel status
```

## 4. Vérifier, depuis un téléphone en 4G (Tailscale coupé)

- `https://<ton-domaine>.ts.net:8443/api/w/<jeton>` : la wishlist s'affiche.
- `https://<ton-domaine>.ts.net:8443/` et `…:8443/connexion` : **404**.
- `https://<ton-domaine>.ts.net/` : **ne répond pas** (le cockpit n'est pas sur Internet).

Si l'une des deux dernières lignes s'ouvre, refermer tout de suite (ci-dessous) et ne pas envoyer de lien.

## Refermer

```bash
tailscale funnel --https=8443 off
```

Et, dans SYLAS, Inventaire › Wishlist › « Partager par un lien » : « Retirer » chaque lien.
