# Recette du lot 07 — Notes et Homestead

## 1. Vérifié automatiquement (3 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing), branche `lot-07-notes-homestead` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Tests unitaires                           | `npm test`                                            | 29 fichiers, 289 tests réussis (24 nouveaux : document d'une note, liens sûrs, texte et mentions, modèles, morceaux, client Text Embeddings Inference, citation du jour, prompts du compte rendu et des alertes, import Notion des blocs et des pages ; zones et libellés, mois, potager, note d'un terrain, expéditeurs ; service d'empreintes du NAS)                                                                                                                                                                        |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 30 fichiers, 314 tests réussis (14 nouveaux : `notes.integration.ts` contre un faux Claude et un faux service d'empreintes, `homestead.integration.ts` contre un faux Claude et une fausse API Notion). Corrigé au passage : un test du lot 5 (`sport.integration.ts`) échouait quand il était lancé après 16 h, ses arrivées à la salle « dans 8 heures » tombant le lendemain ; elles sont maintenant ancrées à 9 h le jour même                                                                                             |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)             | Réussie ; 10 pages et 20 routes API ajoutées ; TipTap chargé par la seule fiche d'une note                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 47 tests réussis (4 nouveaux parcours du lot 7) ; aucune violation WCAG 2.2 AA sur Notes, fiche d'une note, Citations, Homestead, fiche d'un espace, Potager, Terrains, Dossier. Relevé et corrigé : les boutons « T2 », « T3 » et « 1. » de la barre d'outils avaient un nom qui ne contenait pas leur texte visible (WCAG 2.5.3), les cases à cocher d'une note faisaient 18 px et portaient un libellé anglais de TipTap, la note d'un terrain et les marques du potager portaient un `aria-label` interdit sur un `<span>` |
| Données de démonstration                  | `npm run demo:seed` ×2                                | Cinq espaces sur les quatre systèmes, cinq éléments, cinq plantes et les tâches du potager du mois (vraie fonction de la règle), critères et trois annonces dont une notée, trois notes (une épinglée mentionnée par une autre) et un modèle, trois citations ; la seconde exécution ne crée rien                                                                                                                                                                                                                              |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Notes, fiche d'une note, Modèles, Citations, Réglages › Notes, Homestead, fiche d'un espace, Potager, Terrains et Dossier conformes au design HUD ; sur iPhone (Notes, fiche d'une note, Homestead, Potager), les panneaux s'empilent et la barre d'outils passe à la ligne                                                                                                                                                                                                                                                    |
| Dépendances                               | `npm audit --omit=dev`                                | Sept paquets TipTap (voir la note du lot) ; 0 vulnérabilité dans ce qui part en production                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Intégration continue (pull request n° 33) | GitHub Actions                                        | Pull request n° 33 : trois jobs verts (run 47146875341) : vérifications (lint, types, tests unitaires et d'intégration, migrations, construction), bout en bout (Playwright), images Docker avec sauvegarde et test de restauration                                                                                                                                                                                                                                                                                            |

Ce que les tests prouvent notamment :

- **Document d'une note** : seuls les blocs et marques permis passent ; une image, un lien `javascript:`, une mention sans identifiant ou un titre 4 sont **refusés** et la note ne change pas ; le texte brut, les mots et l'extrait suivent le document.
- **Mentions** : « [[ » relie la note à l'élément (lien « Mentionne »), qui la montre dans ses rétroliens ; une mention retirée défait le lien (événement `link.deleted`) ; une mention vers un élément disparu est ignorée.
- **Modèles et réunions** : une note part d'un modèle fourni ou d'une note-modèle (une note ordinaire n'en est pas un) ; deux clics simultanés sur « Prendre des notes » ne font qu'**une** note de réunion.
- **Mémo vocal** : le texte dicté est rangé avec la réunion en cours ; le compte rendu de Claude (faux serveur, **sans outil**, mémo encadré comme donnée non fiable) s'ajoute à la note ; la tâche est **proposée**, jamais créée ; une réponse invalide compte comme un échec, cinq échecs donnent « échoué » et le mémo se relance ; un jeton d'une autre portée est refusé.
- **Citations** : la citation du jour reste la même toute la journée.
- **Recherche par le sens** : empreintes calculées une fois, recalculées quand le texte ou le modèle change ; la note la plus proche d'une question vient en tête ; une note retirée disparaît ; sans service, l'écran le dit et la recherche par mots reste.
- **Homestead** : espaces par zones, phases et budget, éléments sur plusieurs espaces, totaux par zone ; une zone inconnue est refusée ; une dépense d'Actual se relie et se délie ; événements sans nom ni montant.
- **Potager** : une tâche par geste et par mois, reliée aux plantes, jamais deux fois ; les idées et les abandons ne comptent pas ; on ne récolte que ce qui est en terre.
- **Terrains** : note sur 100 depuis les critères et les notes d'Alex ; une adresse déjà connue ne fait pas de doublon ; une annonce écartée sort de la liste ; seules les alertes des sites choisis (et récentes) sont lues, par Claude **sans outil** ; une adresse `javascript:` est oubliée.
- **Import Notion** (fausse API) : notes (étiquette, épinglée, contenu), citations, espaces, éléments et plantes avec leurs relations ; une valeur inconnue (« Zone : Piscine ») est signalée et laissée vide ; un rejeu ne recrée rien et ne touche pas à ce qu'Alex a changé.
- **Parcours** : note écrite au clavier (« / » pour des cases, « [[ » vers une autre note), rétrolien, épingle, recherche ; citation du jour au cockpit ; note de réunion depuis l'agenda, mémo posté avec un jeton « Notes », compte rendu et tâche proposée ; espace, élément, plante et tâche du mois, terrain noté, dossier ; aucune violation WCAG 2.2 AA sur ces écrans.

## Limites de cette vérification

- **Service d'empreintes réel** : la recherche par le sens est vérifiée avec un faux service (sac de mots) ; le vrai modèle (`multilingual-e5-small` dans Text Embeddings Inference) se télécharge et se juge sur le NAS (partie 2).
- **Claude réel** : le compte rendu et la lecture des alertes sont vérifiés contre un faux Claude ; leur qualité se juge sur de vrais mémos et de vraies alertes.
- **Notion réel** : l'import est vérifié contre une fausse API qui reproduit la forme des bases d'Alex ; l'essai sur ses vraies bases dira les valeurs inconnues.
- **Dictée de l'iPhone** : le Raccourci n'est pas automatisable ici ; le parcours poste le texte comme lui.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 06 validées ; lot 07 déployé ([mise à jour sur le NAS](../lots/LOT-07.md#mise-à-jour-sur-le-nas)) ; worker en marche.

### Recherche par le sens

- [ ] `COMPOSE_PROFILES` avec `notes`, `SYLAS_EMBEDDINGS_URL=http://embeddings` ; `docker compose up -d` ; le service dit « Ready » ([runbook](../runbooks/recherche-par-le-sens.md)).
- [ ] Réglages › Notes : « Branchée » ; « Notes indexées » atteint le total en quelques minutes.
- [ ] Notes › « Par le sens » : une question en français sans les mots exacts trouve la bonne note.

### Notes

- [ ] Sur le Mac : une note avec titres, liste, cases, citation, code ; « / » et « [[ » au clavier ; fermer l'onglet juste après avoir tapé : rien n'est perdu.
- [ ] Une note qui en mentionne une autre : la seconde montre le rétrolien.
- [ ] Un modèle à soi (« En faire un modèle »), puis une note partie de ce modèle.
- [ ] Sur l'iPhone : lire et corriger une note ; la barre d'outils reste utilisable.
- [ ] Une citation ajoutée ; le lendemain, la citation du jour au cockpit.

### Réunions et mémo vocal

- [ ] Jeton « Notes » créé et rangé dans Bitwarden ; Raccourci « Mémo pour SYLAS » ([runbook](../runbooks/raccourci-memo.md)).
- [ ] Pendant ou juste après un vrai rendez-vous de l'agenda : « Dis Siri, mémo pour SYLAS » ; la notification nomme la réunion.
- [ ] Cinq minutes plus tard : un compte rendu juste, sans invention, et les tâches dans Assistant › À valider ; en valider une.
- [ ] « Prendre des notes » sur un événement ouvre la note de réunion ; un second clic ouvre la même.

### Import Notion

- [ ] Essai sur les vraies bases (Notes, Resources, citations, Rooms, Catégories élément, Plantes et arbre) ; les valeurs inconnues sont comprises ([runbook](../runbooks/importer-depuis-notion.md#notes-citations-et-homestead-lot-7)).
- [ ] `--appliquer` : notes et citations présentes, espaces avec leurs éléments et plantes ; un second passage n'ajoute rien.

### Homestead

- [ ] Homestead : les espaces par phase, le tableau zones × budget juste ; une dépense réelle reliée à un espace.
- [ ] Potager : le tableau des douze mois ; au début du mois suivant (8 h 20), une tâche par geste avec les bonnes plantes, et une seule.
- [ ] Terrains : critères posés ; une vraie alerte Immoweb (ou autre site choisi) donne ses annonces, notées ; une alerte d'un autre expéditeur ne donne rien.
- [ ] Dossier : imprimé (ou enregistré en PDF) depuis le Mac, lisible en noir sur blanc.

Signature d'Alex : ……………………… Date : ………………
