# Recette du lot 11 — Trouvailles du Homestead

## 1. Vérifié automatiquement (4 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing), branche `lot-11-trouvailles` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                                   |
| Tests unitaires                           | `npm test`                                            | 33 fichiers, 362 tests réussis (17 nouveaux : lien et texte séparés, lien nettoyé, adresses publiques seulement, aperçu et image vérifiée, redirections refusées, proposition de Claude, lecture du catalogue de Notion)        |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 34 fichiers, 362 tests réussis (11 nouveaux : `homestead-finds.integration.ts`)                                                                                                                                                 |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)             | Réussie ; une page (`/homestead/trouvailles`) et cinq routes API ajoutées                                                                                                                                                       |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 67 tests réussis (5 nouveaux parcours du lot 11) ; aucune violation WCAG 2.2 AA sur Trouvailles (ordinateur et téléphone)                                                                                                       |
| Données de démonstration                  | `npm run demo:seed`                                   | Dix trouvailles rangées (équipements, idées, liens utiles, avec pour et contre, espaces et besoins), une trouvaille partagée avec sa proposition, une idée dictée ; un lieu de démonstration avec pays, type de lieu et risques |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Trouvailles (À trier avec une proposition, recherche, thèmes, cartes), filtre « Eau », et sur iPhone la page entière sans débordement                                                                                           |
| Dépendances                               | —                                                     | Aucune nouvelle dépendance                                                                                                                                                                                                      |
| Intégration continue (pull request n° 42) | GitHub Actions                                        | Trois jobs verts (run 47292793041) : vérifications (lint, types, tests unitaires et d'intégration, migrations, construction), bout en bout (Playwright), images Docker avec sauvegarde et restauration                          |

Ce que les tests prouvent notamment :

- **Ce qu'Alex colle, partage ou dicte** : le lien est séparé du texte et nettoyé (paramètres de suivi, ancre) ; un lien avec identifiant ou hors http(s) est refusé ; un même lien partagé deux fois (même avec un autre suivi) ne fait qu'une fiche, et le second texte complète ses notes ; le titre provisoire reste court.
- **Aperçu** : seules les adresses publiques sont contactées (privé, boucle, lien local, CGNAT et Tailscale, IPv6 locales et IPv6 qui embarquent une IPv4 refusés), à la résolution et après chaque redirection ; une redirection vers le réseau local, un port inattendu ou un nom local sont refusés ; une image qui n'est ni JPEG, ni PNG, ni WebP (un SVG, du HTML) est jetée ; titre et description lus dans Open Graph, sinon dans `<title>` ; l'image est rendue absolue.
- **Claude** : la trouvaille part entre balises, sans l'image ; un numéro d'espace hors liste est oublié, un prix absurde aussi ; sans clé, la trouvaille attend ; après trois échecs, elle reste « à trier » sans proposition.
- **Base** : une trouvaille « à trier » n'a pas de sorte ; valider une proposition la range, une seconde validation est refusée ; un lien modifié vers un lien existant est refusé ; un lien modifié relance l'aperçu ; retirer libère le lien et est audité ; la recherche trouve par mot (titre, pour, site, rayon), thème, sorte et espace ; un espace montre aussi les trouvailles de ses besoins, et le plan 3D aussi, sauf les écartées ; les lieux gardent pays, type de lieu, distance et risques ; les événements ne disent ni titre, ni lien, ni texte, ni prix.
- **Import de Notion** : sections reconnues par leur titre (thème, rayon, boîte à idées, inspiration, ressources, guide, idées de vente), nom en gras et lien gardés, ✅ et ❌ en pour et contre, doublons fusionnés, rubrique inconnue signalée et rangée dans « Autres » ; équipements rattachés à leur besoin ; lieux avec pays, risques et type de lieu ; rejouer n'ajoute rien.
- **Parcours** : une idée et un lien ajoutés par le champ unique, un doublon refusé ; un jeton « Homestead » créé, une dictée déposée par l'iPhone (le jeton n'ouvre pas les autres portes, la réponse ne répète pas le texte) ; le worker joué : aperçu simulé, trois propositions du faux Claude ; une proposition validée, une corrigée, une validée telle quelle ; recherche par mot, thème et sorte ; une fiche modifiée (état, pour et contre) ; la palette mène au champ, curseur dedans ; la fenêtre « Équipements et idées » du plan 3D et la fiche de l'espace ; sur téléphone, rien ne déborde ; aucune violation WCAG 2.2 AA.

## Limites de cette vérification

- **Vrais sites** : l'aperçu est vérifié avec des pages simulées ; certains sites (Instagram, Amazon) refusent souvent les robots, à voir sur de vrais liens.
- **Vraie page Notion** : l'import est vérifié sur des blocs fictifs qui imitent la forme de la page ; l'essai (`--details`) sur la vraie page dira ce qui est reconnu.
- **iPhone** : le Raccourci se vérifie sur l'iPhone d'Alex ; le parcours appelle la même adresse avec le même jeton.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 10 validées ; n° 40 et 41 fusionnées ; lot 11 déployé ([mise à jour sur le NAS](../lots/LOT-11.md#mise-à-jour-sur-le-nas)) ; worker en marche ; clé Claude réglée.

### Reprendre Notion

- [ ] Essai de l'import (`--catalogue`, `--equipements`, `--lieux`, `--details`) : les nombres annoncés ressemblent à la page ; lire les rubriques rangées dans « Autres ».
- [ ] `--appliquer` ; Homestead › Trouvailles : les thèmes et leurs nombres ; une heure plus tard, les images des liens.
- [ ] Notes : « Guide esthétique du Homestead » épinglée, « Idées de vente potentielle ».
- [ ] Terrains : les lieux de Notion, avec « Le lieu » (pays, type de lieu, distance, risques).
- [ ] Rejouer l'import : rien de nouveau.

### Ajouter vite

- [ ] Coller un lien dans le champ unique ; écrire une idée ; recoller le même lien : « Ce lien est déjà dans tes trouvailles. »
- [ ] ⌘K → « Ajouter une trouvaille au Homestead » : le curseur est dans le champ.
- [ ] Raccourci « Pour le Homestead » ([runbook](../runbooks/raccourci-homestead.md)) : partager une page depuis Safari, puis depuis Instagram.
- [ ] « Dis Siri, Homestead » : dicter une idée.

### Ranger et retrouver

- [ ] Dix minutes plus tard : image et titre des liens, « Proposition de Claude » ; valider une proposition, en corriger une, en ranger une soi-même.
- [ ] Chercher par un mot sans accent, par thème, par espace ; « Tout voir ».
- [ ] Modifier une fiche : état « Choisi », pour et contre, prix ; ranger une trouvaille dans un espace : elle apparaît sur la fiche de l'espace et dans la fenêtre « Équipements et idées » du plan 3D.
- [ ] Sur l'iPhone : Trouvailles s'ouvre, la recherche marche, rien ne déborde.

### Sécurité

- [ ] Réglages › Automatisations : « Trouvailles du Homestead » annonce son action sortante (les sites des liens).
- [ ] Un lien vers une adresse du réseau local (par exemple celle de Home Assistant) : la trouvaille reste sans aperçu.

Recette validée par Alex le : \_\_\_\_\_\_\_\_
