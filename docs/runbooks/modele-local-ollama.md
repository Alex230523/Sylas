# Un modèle local avec Ollama

Quand : pour qu'un usage de l'IA (le tri des mails, l'assistant…) tourne sur le Mac, sans rien envoyer à Anthropic ni rien payer. Décision : [ADR 0048](../decisions/0048-ia-multifournisseur.md). Lot : [LOT-18](../lots/LOT-18.md).

**Rien ne change tant que tu ne le décides pas.** Chaque usage garde son modèle Claude ; un modèle local ne s'adopte qu'après le jeu de test du tri.

## 1. Installer Ollama sur le Mac

1. Télécharger Ollama sur [ollama.com](https://ollama.com) (gratuit), l'installer, l'ouvrir : une icône de lama apparaît dans la barre des menus.
2. Dans le Terminal, télécharger un modèle :

   ```bash
   ollama pull qwen3:8b
   ```

   Un modèle de 8 milliards de paramètres demande environ 6 Go de disque et 8 Go de mémoire vive libre pendant qu'il répond. Sur un Mac de 8 Go, prendre plus petit (`llama3.2:3b`).

3. Vérifier : `ollama list` montre le modèle.

## 2. Le brancher dans SYLAS

1. SYLAS → **Réglages › IA** → **Fournisseurs** → **Ollama (local)** :
   - **Activé** ;
   - adresse `http://host.docker.internal:11434` (SYLAS tourne dans Docker : c'est ainsi qu'il voit le Mac) ;
   - les **données** qu'il peut recevoir : toutes, puisque rien ne sort du Mac.
2. **Enregistrer**, puis **Tester Ollama** : la liste des modèles installés s'affiche.

## 3. Évaluer avant d'adopter

Le tri des mails a son jeu de test (cent mails fictifs, et tes corrections si tu le veux). Dans le dossier `deploy/` :

```bash
docker compose run --rm worker npm run ai:eval -- --modele ollama:qwen3:8b
docker compose run --rm worker npm run ai:eval -- --modele ollama:qwen3:8b --avec-corrections
```

- « Réussi : tous les critères atteignent leur seuil » : le modèle peut trier.
- « ÉCHEC » : garder Claude pour le tri. Un modèle local peut rester utile pour un usage moins exigeant (le genre des livres, le tri des captures).

Le jeu de test sur Ollama ne coûte rien. Il prend plusieurs minutes : un modèle local est plus lent qu'une API.

## 4. Choisir le modèle d'un usage

**Réglages › IA** → **Modèle de chaque usage** :

- **Modèle** : le modèle préféré de l'usage. « Par défaut » revient au modèle Claude.
- **Secours** : essayé si le premier fournisseur est en panne (Mac éteint, plafond atteint). Exemple : Ollama d'abord, Claude en secours. Un refus du modèle n'appelle jamais le secours.

Chaque appel est noté dans **Derniers appels**, avec son fournisseur (« ollama · qwen3:8b ») et un coût de 0 €.

## La politique des données

- Chaque usage déclare ce qu'il envoie : données publiques, personnelles, de tiers (mails, documents), finances. La colonne « Données » le montre.
- Chaque fournisseur reçoit les catégories que tu coches. Un usage routé vers un fournisseur qui ne reçoit pas ses données part au secours, ou ne part pas, et l'erreur dit pourquoi.
- La santé ne part chez aucun fournisseur.
- Un fournisseur qui se sert des données pour entraîner ses modèles (l'offre gratuite de Gemini, par exemple) ne recevrait que des données publiques, quoi qu'on coche.

## En cas de problème

| Symptôme                                                      | Cause, remède                                                                                                        |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| « Ollama injoignable à cette adresse »                        | Ollama fermé (icône du lama absente) : l'ouvrir. Sinon, essayer `OLLAMA_HOST=0.0.0.0` dans les réglages d'Ollama.    |
| « modèle … absent d'Ollama »                                  | `ollama pull <nom>` sur le Mac.                                                                                      |
| Les réponses arrivent après plusieurs minutes, ou pas du tout | Modèle trop gros pour la mémoire du Mac : en prendre un plus petit. SYLAS attend 5 minutes au plus, puis le secours. |
| « aucun fournisseur permis pour cet usage »                   | Les données de l'usage ne sont cochées chez aucun fournisseur de sa route : les cocher, ou changer de modèle.        |
