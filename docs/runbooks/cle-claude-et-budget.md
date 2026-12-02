# Clé Claude et plafond de dépense

Quand : à l'installation du lot 2, pour changer de clé (fuite, rotation annuelle), quand SYLAS prévient que le plafond du mois est atteint, ou avant de changer un prompt ou un modèle. Décision : [ADR 0017](../decisions/0017-ia-claude.md).

Sans clé, rien ne casse : les mails arrivent « tri en attente », l'assistant et les textes de SYLAS attendent.

## 1. Créer la clé chez Anthropic

Sur la [Claude Console](https://console.anthropic.com), avec le compte d'Alex :

1. **Billing** : ajouter un moyen de paiement ou des crédits, et régler une **limite de dépense mensuelle** (par exemple 15 $) : c'est le filet de sécurité côté Anthropic.
2. **API keys › Create key** : nom `SYLAS NAS`. Copier la clé (`sk-ant-…`) dans Bitwarden (élément « SYLAS — clé Claude ») : la Console ne la remontre plus.

## 2. La donner à SYLAS

SYLAS → **Réglages › IA** → **Clé API Anthropic** → **Enregistrer la clé** (connexion récente demandée). Elle est chiffrée en base avec les clés de chiffrement de SYLAS ([clés et secrets](cles-et-secrets.md)) ; seuls ses 4 derniers caractères sont affichés, et la sauvegarde ne la contient que chiffrée.

Une clé fixée sur le serveur (`ANTHROPIC_API_KEY` ou `ANTHROPIC_API_KEY_FILE`, utile en développement) passe devant celle de Réglages ; la page le signale.

## 3. Régler SYLAS

Dans **Réglages › IA** :

- **Plafond du mois** (10 $ par défaut) : avant chaque appel, SYLAS vérifie que la dépense du mois plus le coût maximal de l'appel restent sous le plafond. Au-delà, plus aucun appel jusqu'au 1er du mois, et une notification le dit.
- **Météo du briefing** : lieu et coordonnées (Bruxelles par défaut ; Open-Meteo, gratuit, sans compte).
- **Dépense par usage** et **Derniers appels** : tri des mails, brouillons, briefing, assistant… avec jetons et coût, jamais le contenu.

## 4. Vérifier

- Un mail arrivé après le branchement est trié dans les 2 minutes (Mails : type, urgence, résumé).
- **Assistant** : « Qu'est-ce que j'ai aujourd'hui ? » reçoit une réponse.
- Réglages › IA › Derniers appels : des lignes « OK ».

## Changer de clé

1. Console → **Create key** (nouvelle clé), la coller dans Réglages › IA (elle remplace l'ancienne).
2. Vérifier un appel « OK » dans Derniers appels.
3. Console → **API keys** → désactiver puis supprimer l'ancienne clé.

En cas de fuite : commencer par supprimer la clé dans la Console (tout s'arrête), puis faire les étapes 1 et 2.

## Plafond atteint

- Normal en fin de mois chargé : attendre le 1er, ou relever le plafond dans Réglages › IA (et dans la Console si la limite d'Anthropic bloque aussi).
- Inhabituel : regarder **Dépense par usage** (quel usage s'emballe ?) et le journal des **Automatisations** (une règle qui tourne en boucle ?). Couper la règle en cause.

## Avant de changer un prompt ou un modèle

Le tri des mails a un jeu de test de 100 mails fictifs (`src/ai/eval`), plus les corrections d'Alex lues dans sa base. Sur le NAS, après avoir déployé la version à essayer **sans l'activer** :

```sh
docker compose run --rm worker npm run ai:eval -- --avec-corrections --details
```

Le rapport donne, critère par critère (type, urgence, contexte, échéance, réponse attendue, colis, demande d'utilisateur), le taux de réussite et son seuil. Code de sortie 1 = au moins un critère sous son seuil : ne pas activer. Coût : quelques centimes (usage « Jeu de test du tri »).
