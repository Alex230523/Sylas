# Raccourcis : Rappels et Notes d'Apple vers SYLAS

Quand : pour faire passer dans SYLAS ce que tu notes dans **Rappels** ou **Notes** sur l'iPhone (lot 20, paquet « Pratique »). Compter 15 minutes pour les deux. Apple n'ouvre ni Rappels ni Notes à un serveur (plus de CalDAV pour les Rappels depuis iOS 13, aucune API pour Notes) : c'est l'iPhone qui envoie, par l'app Raccourcis.

Il faut deux jetons, créés dans **Réglages › Raccourcis** (copiés une seule fois, à garder dans Bitwarden) :

- portée **Capture** (`sylas_cap_…`) pour les Rappels : il ne permet que d'ajouter une tâche « à trier » ;
- portée **Notes** pour les Notes : il ne permet que de déposer une note, jamais d'en lire une.

Dans les deux Raccourcis, l'adresse de SYLAS est celle de Tailscale (`https://sylas.<ton-réseau>.ts.net`) : l'iPhone doit être sur Tailscale.

## 1. « Rappels → SYLAS » : vider une liste dans SYLAS

Principe : tu notes vite dans une liste Rappels nommée **SYLAS** (Siri, Apple Watch, widget) ; le Raccourci envoie chaque rappel à SYLAS comme tâche « à trier », puis le marque terminé. Rien n'est envoyé deux fois.

1. App **Rappels** : créer la liste **SYLAS**.
2. App **Raccourcis** → **+** → nom « Rappels → SYLAS ». Actions, dans l'ordre :
   1. **Rechercher des rappels** : Liste est SYLAS, Est terminé est désactivé.
   2. **Répéter avec chaque élément** :
      1. **Texte** : `Élément de répétition` (son titre), puis, si tu veux garder l'échéance, une espace et `Date d'échéance` formatée en **Personnalisé** `dd/MM/yyyy HH:mm`. SYLAS comprend « 18/12/2027 09:30 » comme l'échéance.
      2. **Obtenir le contenu de l'URL** : `https://…/api/capture`, Méthode **POST**, En-têtes `Authorization` = `Bearer sylas_cap_…`, Corps **JSON** avec `text` = le Texte ci-dessus.
      3. **Si** le résultat contient `"ok":true` → **Définir le rappel** `Élément de répétition` : **Est terminé** activé. Sinon, rien : il repartira au prochain passage.
3. **Automatisation** (onglet Automatisation → **+** → Heure de la journée, 7 h et 19 h par exemple, **Exécuter immédiatement**) : le Raccourci tourne seul.

Les tâches arrivent dans **Tâches › À trier**, contexte et catégorie à choisir, comme une capture par Siri ([raccourci-siri.md](raccourci-siri.md)).

## 2. « Partager vers SYLAS » : une note d'Apple dans les notes de SYLAS

1. App **Raccourcis** → **+** → nom « Partager vers SYLAS » → **Détails** : **Afficher dans la feuille de partage** ; types reçus : **Texte** et **Notes**.
2. Actions :
   1. **Obtenir le texte depuis** l'entrée du raccourci.
   2. **Obtenir le contenu de l'URL** : `https://…/api/capture/note`, Méthode **POST**, En-têtes `Authorization` = `Bearer sylas_cap_…` (jeton **Notes**), Corps **JSON** : `texte` = le texte, `nature` = `note`.
   3. **Afficher la notification** : la valeur `message` du résultat (« Note rangée dans tes notes. »).
3. Dans Notes : une note → **Partager** → **Partager vers SYLAS**.

Avec `nature` = `note`, SYLAS range la note **telle quelle** dans **Notes**, titrée par sa première ligne : ni rattachement à une réunion, ni compte rendu de Claude. Sans `nature`, c'est un mémo dicté ([raccourci-memo.md](raccourci-memo.md)) : rattaché à la réunion qui vient d'avoir lieu et résumé.

## En cas de problème

- **« jeton de capture absent, révoqué ou inconnu »** ou **« sans la portée Notes »** : jeton mal copié, révoqué, ou de la mauvaise portée. En créer un dans Réglages › Raccourcis.
- **Le Raccourci attend puis échoue** : l'iPhone n'est pas sur Tailscale.
- **« trop de captures en une minute »** : plus de 30 rappels d'un coup ; le reste partira au passage suivant (les rappels non envoyés ne sont pas marqués terminés).
- **Une note longue est coupée** : 50 000 caractères au plus par note.
