# Raccourci « Note dans SYLAS » (Siri et feuille de partage)

Quand : une fois par iPhone (ou iPad, ou Mac). Décision : [ADR 0015](../decisions/0015-jetons-de-capture.md).

Le Raccourci envoie une phrase à SYLAS, qui la range en tâche **à trier** avec la saisie rapide française (« demain 9h », « #tigerstorm », « !haute »…). Il ne fonctionne que lorsque l'iPhone est sur Tailscale.

## 1. Créer un jeton

1. SYLAS → **Réglages › Raccourcis iOS** (connexion récente demandée).
2. Nom de l'appareil : `iPhone d'Alex` → **Créer un jeton**.
3. **Copier** le jeton tout de suite (il ne sera plus affiché) et le garder dans Bitwarden, puis **J'ai copié le jeton**.

## 2. Construire le Raccourci

Dans l'app **Raccourcis** → **+** :

1. Nom : **Note dans SYLAS** (c'est la phrase à dire : « Dis Siri, note dans SYLAS »).
2. Action **Dicter le texte** (langue : français).
3. Action **Obtenir le contenu de l'URL** :
   - URL : l'adresse affichée dans Réglages › Raccourcis iOS (`https://sylas.<tailnet>.ts.net/api/capture`) ;
   - Méthode : **POST** ;
   - En-têtes : `Authorization` = `Bearer ` suivi du jeton ;
   - Corps de la requête : **JSON**, champ `text` = **Texte dicté**.
4. Action **Obtenir la valeur du dictionnaire** : clé `message`.
5. Action **Énoncer le texte** (ou **Afficher le résultat**).

Siri répond par exemple : « C'est noté : Appeler le garage pour lundi 2 novembre à 09 h 00. »

## 3. Partager depuis Safari (facultatif)

Dans les réglages du Raccourci : **Afficher dans la feuille de partage** (types : URL, texte). Ajouter au corps JSON un champ `url` = **Entrée du raccourci** : le lien est gardé dans les notes de la tâche.

## Sécurité

- Le jeton ne permet **que** d'ajouter une tâche à trier : rien lire, rien modifier.
- iPhone perdu : **Réglages › Raccourcis iOS › Révoquer** (voir aussi [téléphone perdu](telephone-perdu.md)).
- 30 captures par minute au plus par jeton.
