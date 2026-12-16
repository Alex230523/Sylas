# Raccourci « Dis Siri, SYLAS » (assistant)

Quand : une fois par iPhone (ou iPad, ou Apple Watch par l'iPhone), après avoir donné une clé Claude à SYLAS ([clé Claude et budget](cle-claude-et-budget.md)). Décisions : [ADR 0019](../decisions/0019-assistant.md), [ADR 0022](../decisions/0022-voix-gratuites.md).

Le Raccourci dicte une question, l'envoie à l'assistant de SYLAS et fait lire la réponse par Siri. Il ne fonctionne que lorsque l'iPhone est sur Tailscale. C'est un autre Raccourci que « Note dans SYLAS » ([raccourci-siri](raccourci-siri.md)), avec un autre jeton.

## 1. Créer un jeton de portée « assistant »

1. SYLAS → **Réglages › Raccourcis iOS** (connexion récente demandée).
2. Nom de l'appareil : `iPhone d'Alex (Siri)`, **Portée** : **Assistant (Dis Siri, SYLAS)** → **Créer un jeton**.
3. **Copier** le jeton tout de suite (il ne sera plus affiché), le garder dans Bitwarden, puis **J'ai copié le jeton**.

## 2. Construire le Raccourci

Dans l'app **Raccourcis** → **+** :

1. Nom : **SYLAS** (c'est la phrase à dire : « Dis Siri, SYLAS »).
2. Action **Dicter le texte** (langue : français ; arrêter l'écoute « après une pause »).
3. Action **Obtenir le contenu de l'URL** :
   - URL : l'adresse « Assistant » affichée dans Réglages › Raccourcis iOS (`https://sylas.<tailnet>.ts.net/api/assistant/siri`) ;
   - Méthode : **POST** ;
   - En-têtes : `Authorization` = `Bearer ` suivi du jeton ;
   - Corps de la requête : **JSON**, champ `text` = **Texte dicté**.
4. Action **Obtenir la valeur du dictionnaire** : clé `reply`.
5. Action **Énoncer le texte** (voix française).

## 3. Utiliser

- « Dis Siri, SYLAS » → « Qu'est-ce que j'ai demain ? », « Quels mails attendent une réponse ? », « Rappelle-moi de réserver le terrain jeudi ».
- Une question posée dans les **10 minutes** poursuit la même conversation (lisible dans SYLAS › Assistant, marquée « Siri »).
- Une action demandée n'est jamais faite tout de suite : elle devient une **proposition** (« SYLAS te propose une action »), à valider dans SYLAS (Aujourd'hui › À valider, ou Assistant).

## Sécurité

- Le jeton ne permet **que** de poser des questions et de créer des propositions : il ne valide rien, ne lit rien d'autre.
- 10 questions par minute au plus par jeton.
- La dictée passe par Siri (Apple) ; le texte de la question part ensuite vers Claude comme une question écrite.
- iPhone perdu : **Réglages › Raccourcis iOS › Révoquer** (voir aussi [téléphone perdu](telephone-perdu.md)).

## En cas de problème

| Ce que Siri dit ou fait                        | Cause probable et remède                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| « Impossible de se connecter au serveur »      | Tailscale n'est pas actif sur l'iPhone : l'ouvrir (ou activer « VPN à la demande »).        |
| « Ce Raccourci n'a plus de jeton valable… »    | Jeton révoqué, mal copié ou de portée « capture » : créer un jeton « Assistant » (étape 1). |
| « Trop de questions d'un coup »                | Plus de 10 questions en une minute : attendre.                                              |
| « Je ne peux pas répondre pour l'instant : … » | Pas de clé Claude, plafond du mois atteint, ou Claude indisponible : Réglages › IA.         |
| La réponse arrive après plusieurs secondes     | Normal pour une question qui consulte plusieurs modules (jusqu'à 8 lectures).               |
