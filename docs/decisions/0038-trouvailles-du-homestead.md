# 0038 — Trouvailles du Homestead : un seul endroit, trois façons d'ajouter, Claude propose et Alex range

- **Date** : 2026-12-04
- **Statut** : Acceptée
- **Lot** : 11

## Contexte

Le lot 7 a repris de Notion les espaces, les éléments et les plantes du Homestead. Il restait le reste de la page « Projet Homestead » et de ses bases : le catalogue de produits et de fournisseurs par thème (avec les ✅ et ❌ d'Alex, pour et contre), la boîte à idées, « Design & Inspiration », les outils et ressources, le guide esthétique, les idées de vente, la base des équipements repérés et celle des lieux visités.

Alex veut aussi **ajouter vite** ce qu'il repère (un lien vu sur Instagram, une idée en voiture) et **retrouver facilement** tout cela plus tard.

Choix d'Alex au cadrage :

- trois façons d'ajouter : le **partage de l'iPhone**, un **champ unique** dans SYLAS, la **dictée** à Siri ;
- le rangement : **Claude propose, Alex valide** ;
- l'aperçu d'un lien : **oui, titre et image**.

## Décision

- **Une seule table, `homestead_finds`**, adossée à `items` (sorte `homestead_find`, donc la recherche globale et la palette les trouvent). Trois sortes : équipement (produit ou fournisseur), idée, lien utile. Six états : à trier, à regarder, retenu, choisi, écarté, déjà à moi. Quinze thèmes fixes (énergie, eau, jardin…). Une trouvaille peut être rattachée à un espace et à un besoin (élément) du lot 7 : **rien n'est recopié** de l'espace. Les lieux visités vont dans Terrains (`land_listings`), qui gagne le pays, le type de lieu, la distance et les risques auxquels le lieu résiste.
- **Ajouter, c'est un seul champ** : un lien, un texte, ou les deux mêlés. SYLAS en sépare le lien (nettoyé des paramètres de suivi, jamais avec un identifiant ni hors http(s)) et range la trouvaille dans « À trier ». **Un lien déjà connu n'est pas recréé** : le texte s'ajoute aux notes de la fiche existante (un verrou consultatif évite deux fiches pour deux envois simultanés).
- **Le partage et la dictée de l'iPhone** passent par un Raccourci et un **jeton de portée « homestead »** (`/api/capture/homestead`) : ce jeton ne fait que déposer une trouvaille, ne lit rien, et la réponse ne répète pas ce qui a été envoyé. 30 dépôts par minute au plus.
- **L'aperçu d'un lien est lu par le NAS**, comme le fait une messagerie : titre, description, image Open Graph. Le lien vient d'Alex mais la page ne vient pas de lui, donc :
  - seules les adresses IP **publiques** sont contactées, contrôle fait sur l'adresse réellement résolue à chaque connexion, redirections comprises (un lien ne peut pas faire parler le NAS à Home Assistant ou à la box) ;
  - ports 80 et 443, trois redirections, 5 secondes, 1 Mo de page, 500 Ko d'image ;
  - l'image n'est gardée que si ses octets sont un JPEG, un PNG ou un WebP, puis servie par SYLAS avec `Content-Security-Policy: sandbox` et `nosniff` ;
  - `SYLAS_LINK_PREVIEW=off` coupe tout (les trouvailles restent sans aperçu).
- **Claude Haiku propose le rangement, sans aucun outil** (usage `trouvailles`) : sorte, thème, titre, espace et besoin parmi des **listes numérotées**, prix s'il est écrit, une phrase de résumé. Ce qui part chez Claude : le texte d'Alex, le site, le titre et la description de la page, entre balises `<trouvaille>` (donnée non fiable), et les noms des espaces et des besoins. Jamais l'image, ni les autres trouvailles, ni le budget. Un numéro hors liste est oublié, un prix est borné. **Rien n'est rangé sans Alex** : la proposition préremplit les choix de la carte « À trier » ; Alex corrige ou valide d'un clic. Sans clé ou plafond atteint, la trouvaille attend et Alex peut la ranger lui-même.
- **Une règle du worker** (« Trouvailles du Homestead », toutes les 10 minutes et à chaque ajout) lit 25 aperçus et demande 10 propositions par passage ; trois essais au plus, puis la trouvaille reste sans aperçu ou sans proposition.
- **Retrouver** : la page Homestead › Trouvailles cherche par mots (titre, notes, site, pour et contre, rayon, texte d'origine, titre de la page, sans tenir compte des accents), par thème, sorte, état et espace ; les retenues et choisies d'abord. La fiche d'un espace et la fenêtre « Équipements et idées » du plan 3D montrent les trouvailles rangées à cet endroit.
- **L'import de Notion** suit l'ADR 0016 : lecture seule, essai relu puis écriture en une transaction, rejouable par l'identifiant Notion. Le catalogue garde son thème (titre de section), son rayon (sous-titre), et ses ✅ et ❌ deviennent les pour et les contre ; tout arrive « à regarder », c'est à Alex de retenir. Le guide esthétique et les idées de vente deviennent deux notes. Les fichiers et images de Notion ne sont pas repris : le worker relit l'aperçu de chaque lien importé.
- Événements : `homestead.find_captured` (par quel canal, avec ou sans lien), `homestead.find_changed` (geste et sorte), `import.notion_finds_completed` (des nombres). Jamais un titre, un lien, un texte ou un prix. Retirer une trouvaille est audité (`homestead.find_removed`).

## Conséquences

- Un nouveau service sortant : **les sites des liens partagés** (une requête par lien, depuis le NAS, sans cookie ni identifiant). Il est écrit dans le centre d'automatisations et dans SECURITE.md.
- Un site peut refuser les robots ou ne pas avoir d'Open Graph : la trouvaille garde alors son lien et le texte d'Alex, sans image.
- Une image d'aperçu est stockée en base (500 Ko au plus) : quelques dizaines de mégaoctets pour un catalogue de quelques centaines de liens, sauvegardés avec le reste.
- Un lien importé de Notion et le même lien partagé plus tard ne font qu'une fiche.

## Alternatives écartées

- **Garder Notion pour le catalogue** : deux endroits où chercher, et aucun lien avec les espaces, le plan ni le budget.
- **Ranger automatiquement sans validation** : Alex a choisi de valider ; une page web peut d'ailleurs contenir n'importe quoi.
- **Faire lire la page par Claude (outil de navigation)** : Claude n'a jamais d'outil quand il lit un contenu externe ; le NAS lit, Claude ne voit que du texte.
- **Un service d'aperçu externe** : il verrait chaque lien d'Alex.
- **Une table par sorte** (produits, idées, ressources) : la même recherche et le même rangement pour les trois ; une colonne suffit.
