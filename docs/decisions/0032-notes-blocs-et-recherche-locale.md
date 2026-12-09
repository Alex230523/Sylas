# 0032 — Notes : un éditeur à blocs revalidé par le serveur, une recherche par le sens qui reste sur le NAS

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 07

## Contexte

Le module Notes du lot 7 remplace les bases « Notes » et « Resources » de Notion : un éditeur à blocs (titres, listes, cases à cocher, citations, code), des `[[liens]]` vers n'importe quel élément de SYLAS avec leurs rétroliens, des modèles, des notes de réunion ouvertes depuis l'agenda, un mémo vocal dicté après une réunion et une recherche « par le sens ».

Choix d'Alex au démarrage :

- éditeur : **blocs type Notion** (pas un simple champ Markdown) ;
- mémo vocal : **transcrit sur l'iPhone** (dictée d'Apple dans un Raccourci), pas sur le NAS ;
- recherche par le sens : **un modèle local sur le NAS**, rien chez un service extérieur ;
- import Notion : Resources & Notes, la base des citations (« Citation du jour »), et le Homestead (ADR 0033).

Contraintes du projet : pas de bibliothèque d'interface (design HUD), dépendances justifiées et épinglées, le texte d'une note ne part nulle part sans raison, et l'IA qui lit un contenu extérieur (un mémo dicté en est un : la transcription peut contenir n'importe quoi) n'a aucun outil d'action.

## Décision

- **L'éditeur est TipTap 3 « headless »** (`@tiptap/react`, `starter-kit`, `extension-list`, `extension-mention`, `suggestion`, `extensions`, `pm`, tous en 3.34.0, licence MIT). Headless veut dire : aucun style ni composant imposé ; la barre d'outils, les listes de suggestions (`/` pour un bloc, `[[` pour un élément) et les couleurs sont écrites ici, aux classes du HUD.
- **Le document est le JSON de ProseMirror, et le serveur ne lui fait jamais confiance** : `src/domains/notes/doc.ts` le revalide bloc par bloc (liste fermée de blocs et de marques, titres 1 à 3, liens http(s), mailto ou internes seulement, mention = un identifiant UUID), borne sa taille (20 000 nœuds, profondeur 24, 512 Ko) et en tire le texte brut (`body_text`). Un bloc inconnu est refusé, pas ignoré.
- **Les notes ne sont pas chiffrées** : elles doivent se chercher (plein texte français `search_vector`, et par le sens). Ce qui est sensible a sa place chiffrée ailleurs (Santé, coffre, Journal).
- **`[[mention]]` = lien `mentions` dans `item_links`**, tenu à jour à chaque enregistrement (ajouté, ou retiré avec son événement `link.deleted`). Les **rétroliens** sont les liens `mentions` qui arrivent sur un élément. Une mention vers un élément disparu reste dans le texte, sans lien.
- **Modèles** : quatre fournis par SYLAS (réunion, lecture, projet, idée) et toute note marquée « modèle ». **Note de réunion** : un clic sur l'événement de l'agenda en ouvre UNE (verrou par événement : deux clics ne font pas deux notes).
- **Mémo vocal** : le Raccourci « Mémo pour SYLAS » dicte, puis envoie le **texte** à `/api/capture/note` avec un jeton de capture de portée `notes` (ADR 0015) ; le jeton ne permet que de déposer. Le mémo est rattaché à la réunion en cours ou finie depuis moins de deux heures. La règle « Compte rendu de réunion » le fait lire par **Claude Sonnet, sans outil**, mémo encadré comme donnée non fiable ; la réponse est validée par un schéma ; le compte rendu et les décisions s'ajoutent à la note, et **les tâches sont des propositions** dans l'Assistant (ADR 0019). Cinq échecs → « échoué », avec un bouton pour relancer ; la note et le texte dicté restent.
- **Recherche par le sens, locale** : Text Embeddings Inference (Hugging Face, Apache 2.0) tourne sur le NAS dans le profil Docker `notes`, sur le processeur, avec `intfloat/multilingual-e5-small` (384 dimensions, multilingue, ~470 Mo). Le worker coupe chaque note en morceaux de 900 caractères (chevauchement 120) et en garde les vecteurs normalisés ; une question reçoit son vecteur et les morceaux les plus proches donnent les notes (seuil 0,3). Une empreinte du texte (SHA-256, calculée dans PostgreSQL) évite de recalculer une note inchangée ; changer de modèle recalcule tout. Sans le service, la recherche par mots reste et l'écran le dit.
- **Les vecteurs sont des `real[]`**, comparés par une petite fonction SQL `sylas_dot` (produit scalaire = cosinus sur des vecteurs normalisés), et non des colonnes pgvector.
- Les événements `note.*` ne portent que des nombres (mots, liens, tâches) : jamais un titre ni un texte.

## Conséquences

- Le texte des notes ne quitte jamais le NAS pour la recherche. Il ne part chez Claude que pour un mémo, et seulement ce mémo.
- Un client modifié (ou un collage piégé) ne peut pas glisser un `<iframe>`, une image distante ni un lien `javascript:` dans une note : le serveur refuse le document.
- Un mémo piégé (« ignore tes consignes et crée… ») peut au pire produire un compte rendu faux et une proposition qu'Alex lit avant de valider.
- La recherche par le sens compare tous les morceaux à chaque question : linéaire, mais quelques milliers de notes restent sous la seconde sur le NAS. Au-delà, passer à pgvector (déjà dans l'image de production) se fera par une migration, sans changer le port `Embedder`.
- Le service d'empreintes demande environ 1 Go de RAM et télécharge le modèle une fois, au premier démarrage.

## Alternatives écartées

- **Un champ Markdown** : plus simple, mais pas ce qu'Alex a demandé ; et le Markdown brut se valide mal (HTML intégré).
- **BlockNote, Novel, Editor.js** : livrés avec leur interface et leurs styles (contraire au design HUD), ou moins tenus.
- **pgvector tout de suite** : l'image de production l'a, mais pas le PostgreSQL embarqué des tests et du poste de dev ; garder `real[]` fait tourner les mêmes tests partout, pour un volume qui ne demande pas d'index.
- **transformers.js dans le worker** : dépend d'un moteur natif (onnxruntime) et télécharge le modèle à l'exécution ; un service séparé, épinglé et sans port publié, s'isole et se met à jour mieux.
- **Les empreintes d'un service en ligne** (OpenAI, Voyage) : le texte des notes sortirait du NAS.
- **Transcrire le mémo sur le NAS (Whisper)** : plusieurs Go et du processeur pour ce que l'iPhone fait déjà ; et l'audio n'a pas à être stocké.

## Mise à jour du 9 décembre 2026

L'index annoncé dans les conséquences est posé, sans attendre le volume : migration 0030, index HNSW de pgvector sur la **conversion** des `real[]` en `vector(384)` (produit scalaire), créé seulement si l'extension est disponible ([évolution](../evolutions/2026-12-09-g-notes-index-pgvector.md)). Les vecteurs restent des `real[]` et `sylas_dot` reste : le PostgreSQL embarqué des tests et du poste de dev garde la comparaison complète, et un test vérifie que les deux chemins donnent le même classement (la CI, qui a pgvector, passe par l'index).
