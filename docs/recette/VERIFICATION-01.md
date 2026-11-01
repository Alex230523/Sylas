# Recette du lot 01 — Agenda et tâches

## 1. Vérifié automatiquement (1er novembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Radicale 3.5.10, Chrome for Testing 153), branche `lot-01-agenda-taches` :

| Contrôle                                      | Commande                                                            | Résultat                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                    | `npm run check`                                                     | Aucune erreur                                                                                                                                                 |
| Tests unitaires                               | `npm test`                                                          | 12 fichiers, 93 tests réussis (32 nouveaux : heures de Bruxelles, saisie rapide, répétitions, urgence, modèles, iCalendar, vue semaine, plan d'import Notion) |
| Migrations                                    | `npm run db:migrate` ×2, `npm run db:status`                        | 0008 et 0009 appliquées ; la seconde exécution n'applique rien                                                                                                |
| Schéma d'authentification                     | `npm run db:check-auth`                                             | Conforme à Better Auth 1.7.14                                                                                                                                 |
| Données de démonstration deux fois            | `npm run demo:seed` ×2                                              | Agenda, projet et tâches créés, puis 0 (aucun doublon)                                                                                                        |
| Tests d'intégration (PostgreSQL 18, Radicale) | `npm run test:integration`                                          | 10 fichiers, 97 tests réussis (33 nouveaux : tâches, agenda deux sens, CalDAV réel, import Notion)                                                            |
| Construction de production                    | `npm run build` (dans `npm run test:e2e`)                           | Réussie ; 9 pages et 22 routes API ajoutées                                                                                                                   |
| Parcours de bout en bout + axe                | `npm run test:e2e`                                                  | 13 tests réussis ; aucune violation WCAG 2.2 AA sur tâches, projet, fiche de tâche, agenda, événement, Raccourcis, réglages                                   |
| Worker                                        | `npm run worker` (25 s, données de démonstration)                   | Démarrage, écoute LISTEN, 3 tâches de préparation créées pour le match de démonstration, arrêt propre                                                         |
| Script d'import Notion                        | `npm run import:notion` sans option, identifiant faux, réseau coupé | Messages clairs, code de sortie non nul, aucun secret affiché                                                                                                 |
| Dépendances de production                     | `npm audit --omit=dev`                                              | 0 vulnérabilité (2 ajoutées : ical.js 2.2.1, tsdav 2.5.0)                                                                                                     |
| CI                                            | `actionlint`                                                        | Valide (Radicale installé, test CalDAV obligatoire en CI)                                                                                                     |
| Écrans                                        | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`)               | Cockpit, tâches, agenda (semaine et liste par jour), projets, réglages conformes au design HUD                                                                |

**Intégration continue** (GitHub Actions, 1er novembre 2026) : les trois jobs de la pull request sont verts. Le premier couvre la vérification complète, dont les 10 fichiers d'intégration et le test CalDAV contre un vrai serveur Radicale (obligatoire en CI). Les deux autres couvrent le bout en bout (13 parcours avec axe) puis les images Docker, la sauvegarde et la restauration.

Ce que les tests prouvent notamment :

- **Tâches** : un seul événement `item.updated` par modification ; sous-tâches terminées avec leur tâche ; tâche récurrente en retard → la suivante tombe après aujourd'hui, avec ses sous-tâches, une seule fois même si on rouvre et referme ; « chaque mois » depuis le 31 → 28 février, 31 mars ; modèle « Match Tigerstorm » appliqué une seule fois, jamais à un match annulé ; échéance récurrente créée une seule fois dans son délai ; jeton de capture gardé en empreinte, refusé après révocation, jamais dans l'audit.
- **Agenda** (faux serveur + Radicale réel) : rien n'est relu si le ctag n'a pas changé ; modifications et suppressions de « l'iPhone » suivies ; création, modification et suppression envoyées avec ETag ; plusieurs changements avant l'envoi fusionnés ; création jamais envoyée puis supprimée → aucune requête ; **conflit : la version d'iCloud gagne et une notification part** ; réponse perdue reconnue (pas de doublon ni de faux conflit) ; panne : nouveaux essais espacés, « en échec » après 10, « Réessayer » ; calendrier en lecture seule détecté ; identifiants refusés → « à réautoriser » ; flux PCM : lien vérifié, ETag/304, annulation suivie, jeton du lien jamais en clair ; découverte, ETag et 412 réels contre Radicale.
- **Import Notion** (fausse API, contenu fictif) : lecture seule avec la version d'API épinglée, colonnes Urgent / To Do later / Lore, rubriques, sous-tâches, sous-pages, base structurée paginée ; rejeu sans doublon ni modification ; message clair sans jeton en cas de refus.

## Limites de cette vérification

- **iCloud réel** : pas de compte Apple dans l'environnement de développement. L'adaptateur est vérifié contre Radicale (même protocole CalDAV) ; iCloud lui-même est l'objet de la partie 2.
- **Notion réel** : l'API Notion n'est pas joignable depuis l'environnement de développement ; la structure des pages d'Alex a été relevée en lecture et reproduite avec des exemples fictifs. Le premier import se fait en essai (partie 2).
- **Powerchair Manager** : le format de son flux a été repris de son code (`src/domains/calendar/ics.ts` de PCM) ; à confirmer avec le vrai lien.
- axe ne remplace pas un essai avec VoiceOver ; le glisser-déposer se teste à la souris.

## 2. À vérifier par Alex (NAS, iPhone, Mac)

Prérequis : recette du lot 00 validée, lot 01 déployé ([mises à jour](../runbooks/mises-a-jour.md)), worker en marche.

### Apple Calendar

- [ ] Mot de passe d'application créé et branché ([runbook](../runbooks/connecter-apple-calendar.md)) ; un mauvais mot de passe est refusé sans être gardé.
- [ ] Réglages › Agenda : tous les calendriers iCloud apparaissent ; un contexte choisi pour chacun ; le calendrier par défaut est le bon.
- [ ] Agenda : la semaine montre les événements de l'iPhone, aux bonnes heures (y compris une journée entière et un événement répété).
- [ ] Créer un événement dans SYLAS → visible sur l'iPhone en moins d'une minute.
- [ ] Le modifier dans SYLAS (titre, heure) → modifié sur l'iPhone ; le supprimer → supprimé sur l'iPhone.
- [ ] Créer puis modifier un événement **sur l'iPhone** → visible dans SYLAS après « Synchroniser maintenant » (ou 10 minutes).
- [ ] Conflit volontaire : modifier un événement dans SYLAS, Wi-Fi du NAS coupé ou worker arrêté, le modifier aussi sur l'iPhone, relancer → la version de l'iPhone reste, une notification « changement non appliqué » arrive.
- [ ] Un événement avec alarme ou invités, renommé dans SYLAS, garde son alarme et ses invités sur l'iPhone.

### Powerchair Manager

- [ ] Lien d'abonnement collé (Réglages › Agenda) ; les matchs et entraînements apparaissent en orange (contexte Tigerstorm), en lecture seule.
- [ ] Un match dans les 14 jours a ses trois tâches (transport J-3, matériel J-1, compte rendu J+1), liées au match, une seule fois.

### Tâches

- [ ] Saisie rapide : « Payer l'assurance le 15/11 #perso !haute » → échéance, contexte et importance compris (aperçu avant d'ajouter).
- [ ] Vues Aujourd'hui, À trier, Par contexte, À venir, En attente, Un jour peut-être, Faites cohérentes ; l'urgence (badge) paraît juste.
- [ ] Tâche répétée (« tous les lundis ») cochée → la suivante apparaît au bon lundi.
- [ ] Glisser une tâche sur un créneau de la semaine (Mac) → événement dans Apple Calendar, tâche « prévue » ce jour-là ; même chose avec « Planifier » sur l'iPhone.
- [ ] Réglages › Tâches : catégories adaptées ; échéances récurrentes saisies avec leurs **vraies** dates (AG, UBO, assurances, licences, impôts, carte d'identité).

### Raccourci iOS

- [ ] Jeton créé ([runbook](../runbooks/raccourci-siri.md)) ; « Dis Siri, note dans SYLAS : appeler le garage demain à 9 heures » → Siri confirme, la tâche est « à trier » avec la bonne échéance.
- [ ] Partage d'une page Safari → tâche à trier avec le lien dans ses notes.
- [ ] Jeton révoqué → le Raccourci est refusé.

### Import Notion

- [ ] Intégration Notion en lecture seule créée et connectée à « Second Brain » ([runbook](../runbooks/importer-depuis-notion.md)).
- [ ] Essai : les nombres (projets, tâches, Lore, non importé) correspondent à ce qu'Alex voit dans Notion.
- [ ] Import appliqué ; un second essai annonce 0 nouveauté.
- [ ] Projets Tigerstorm, Prêt, Volte… avec leurs rubriques ; « Urgent » en haute importance ; « To Do later » dans « Un jour peut-être » ; la liste Lore trouvable par ⌘K.

### Cockpit et iPhone

- [ ] Cockpit : « Aujourd'hui », « Trois priorités », « Capture rapide », « Semaine » justes ; aucun widget ne montre de donnée inventée.
- [ ] iPhone (PWA) : agenda en liste par jour, tâches et cockpit lisibles d'une main.
- [ ] Réglages › Modules : couper « Agenda » cache ses widgets et arrête l'envoi ; le rallumer reprend.

## Remarques

_(à compléter pendant la recette)_

## Validation

- [ ] Lot 01 validé par Alex le ………… — la pull request peut être fusionnée (après celle du lot 00) et le lot 02 (mails et IA) peut commencer.
