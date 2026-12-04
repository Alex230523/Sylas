# Raccourcis « Pour le Homestead » et « Dis Siri, Homestead »

Quand : une fois, au lot 11. Décision : [ADR 0038](../decisions/0038-trouvailles-du-homestead.md).

Deux Raccourcis pour ranger une trouvaille (un produit, un fournisseur, une idée, un lien utile) sans ouvrir SYLAS :

- **« Pour le Homestead »**, dans la feuille de partage : depuis Safari, Instagram, TikTok, Amazon…, **Partager › Pour le Homestead**. Le lien (et le texte partagé avec lui) part dans SYLAS ;
- **« Homestead »**, à la voix : « Dis Siri, Homestead », puis dicter l'idée. L'iPhone **transcrit** (dictée d'Apple) et n'envoie que le **texte** : l'audio ne quitte pas le téléphone.

La trouvaille arrive dans **Homestead › Trouvailles › À trier**. Dans les dix minutes, le NAS lit le titre et l'image du lien, et Claude propose sa sorte, son thème et son espace. Tu valides (ou corriges) d'un clic.

L'iPhone doit être sur Tailscale (VPN à la demande) pour joindre SYLAS.

## 1. Créer un jeton « Homestead »

1. SYLAS → **Réglages › Raccourcis iOS** (connexion récente demandée).
2. Nom de l'appareil : `iPhone d'Alex (Homestead)` ; Portée : **Homestead (partage et dictée des trouvailles)** → **Créer un jeton**.
3. Copier le jeton dans Bitwarden (« SYLAS — Homestead »), puis **J'ai copié le jeton**.

Ce jeton ne permet **que** de déposer une trouvaille : il ne lit rien, et la réponse ne répète pas ce qui a été envoyé.

## 2. « Pour le Homestead » (feuille de partage)

App **Raccourcis** → **+** → nommer le raccourci **Pour le Homestead** :

1. Réglages du raccourci (ⓘ) : **Afficher dans la feuille de partage** ; types acceptés : **URL** et **Texte** (décocher le reste).
2. **Obtenir le contenu de l'URL** :
   - URL : l'adresse donnée dans **Réglages › Raccourcis iOS** (`https://sylas.<tailnet>.ts.net/api/capture/homestead`) ;
   - Méthode : **POST** ;
   - En-têtes : `Authorization` = `Bearer ` suivi du jeton ;
   - Corps de la requête : **JSON**, champ `texte` = **Entrée du raccourci**, champ `source` = `partage`.
3. **Obtenir la valeur du dictionnaire** : clé `message`.
4. **Afficher la notification** : la valeur obtenue.

## 3. « Homestead » (à la voix)

Dupliquer **Pour le Homestead**, nommer la copie **Homestead**, puis :

1. Retirer la feuille de partage (ⓘ) ; ajouter en tête **Dicter le texte** : langue **Français (Belgique)**, arrêt **Après une pause**.
2. Dans **Obtenir le contenu de l'URL** : `texte` = **Texte dicté**, `source` = `dictee`.

## 4. Vérifier

- Dans Safari, une page produit → **Partager › Pour le Homestead**. La notification dit « Rangé dans « À trier » du Homestead. ». Partager la même page une seconde fois : « Déjà dans tes trouvailles. » (le texte partagé s'ajoute aux notes de la fiche existante).
- « Dis Siri, Homestead » → « un banc de pierre sous l'olivier ». Même notification.
- SYLAS → **Homestead › Trouvailles** : les deux cartes dans « À trier ». Dix minutes plus tard (règle « Trouvailles du Homestead ») : l'image et le titre du lien, et « Proposition de Claude » avec les choix préremplis. **Ranger** valide.

## À savoir

- Un lien est nettoyé avant d'être gardé (paramètres de suivi comme `utm_source` ou `fbclid` retirés) : le même produit partagé depuis deux applications ne fait qu'une fiche.
- Certains sites refusent les robots ou n'ont pas d'aperçu : la trouvaille garde son lien et ton texte, sans image. Le NAS ne contacte jamais une adresse du réseau local, même si un lien y mène.
- Sans clé Claude (Réglages › IA) ou budget atteint, la trouvaille attend dans « À trier » : tu peux la ranger toi-même, les choix sont sur la carte.
- 30 envois par minute au plus ; 4 000 caractères par envoi.
- Révoquer le jeton (Réglages › Raccourcis iOS) arrête les deux Raccourcis d'un coup.
