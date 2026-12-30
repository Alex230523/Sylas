# Bouton physique d'un consommable

Quand : une fois par bouton (ou étiquette NFC). Suite de l'étape 3 de la refonte d'Inventaire (30/12/2026).

Un bouton connecté, une étiquette NFC ou un Raccourci dit à SYLAS « j'en entame un » : la quantité de l'article baisse de 1, et l'alerte part sous le seuil, comme avec le bouton de la page.

L'appareil qui appelle (iPhone, Home Assistant) doit être sur Tailscale pour joindre SYLAS.

## 1. Créer un jeton « Consommables »

1. SYLAS → **Réglages › Raccourcis iOS** (connexion récente demandée).
2. Nom de l'appareil : `Bouton salle de bain` ; Portée : **Consommables** → **Créer un jeton**.
3. Copier le jeton dans Bitwarden, puis **J'ai copié le jeton**.

Ce jeton ne permet **que** de retirer 1 à un consommable. Un seul jeton peut servir à tous les boutons ; un jeton par appareil permet d'en retirer un sans toucher aux autres.

## 2. Relever l'adresse et l'identifiant de l'article

**Inventaire › Consommables** → le nom de l'article → panneau **Bouton physique** : l'adresse (`https://sylas.<tailnet>.ts.net/api/capture/consommable`) et le corps JSON (`{"id":"…"}`).

## 3a. Étiquette NFC ou Raccourci iOS (sans matériel de plus)

App **Raccourcis** → **Automatisation** → **+** → **NFC** (scanner l'étiquette collée sur l'étagère) → **Exécuter immédiatement** :

- **Obtenir le contenu de l'URL** : l'adresse ; Méthode **POST** ; En-tête `Authorization` = `Bearer ` suivi du jeton ; Corps **JSON**, champ `id` = l'identifiant de l'article.
- **Obtenir la valeur du dictionnaire** : clé `message`.
- **Afficher la notification** : « Noté. Il en reste 5 têtes. »

## 3b. Bouton connecté par Home Assistant

Dans `configuration.yaml` (le jeton dans `secrets.yaml`, jamais en clair) :

```yaml
rest_command:
  sylas_consommable:
    url: "https://sylas.<tailnet>.ts.net/api/capture/consommable"
    method: POST
    content_type: "application/json"
    headers:
      Authorization: !secret sylas_consommables_bearer # « Bearer sylas_cap_… »
    payload: '{"id": "{{ id }}"}'
```

Puis une automatisation par bouton : déclencheur = l'appui du bouton (Zigbee, etc.), action = `rest_command.sylas_consommable` avec `id` = l'identifiant de l'article. Home Assistant doit lui-même être sur le tailnet (module Tailscale).

## 4. Vérifier

- Un appui : la quantité baisse de 1 dans **Inventaire › Consommables**.
- Deux appuis en moins de 5 secondes sur le même article : un seul compte (réponse « Appui déjà noté. »).
- À zéro : l'appel est refusé (409), rien ne change.

## À savoir

- La réponse ne donne pas le nom de l'article, seulement ce qu'il reste.
- 20 appuis par minute au plus par jeton.
- Retirer un bouton : **Réglages › Raccourcis iOS** → **Révoquer** son jeton.
- Erreur d'un appui en trop : « Racheté : +1 » sur la page de l'article.
