# Recette du lot 02 — Mails et IA (+ méga hub)

## 1. Vérifié automatiquement (2 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing 158), branche `lot-02-mails-ia` (avec la maintenance de décembre : Next.js 16.4.6, Better Auth 1.7.28) :

| Contrôle                            | Commande                                              | Résultat                                                                                                                                                                                            |
| ----------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types          | `npm run check`                                       | Aucune erreur                                                                                                                                                                                       |
| Tests unitaires                     | `npm test`                                            | 18 fichiers, 166 tests réussis (71 nouveaux : Claude et prix, masquage, mails et tri, jeu de test du tri, horaires et règles, assistant, météo, contrat SYLAS, image du worker)                     |
| Migrations                          | `npm run db:migrate` ×2, `npm run db:status`          | 0010 à 0013 appliquées ; la seconde exécution n'applique rien                                                                                                                                       |
| Schéma d'authentification           | `npm run db:check-auth`                               | Conforme à Better Auth 1.7.28                                                                                                                                                                       |
| Données de démonstration deux fois  | `npm run demo:seed` ×2                                | Boîte de démonstration (8 mails triés, colis, demande Prêt), application de démo, briefing, digest, proposition, règles ; puis 0 (aucun doublon)                                                    |
| Tests d'intégration (PostgreSQL 18) | `npm run test:integration`                            | 15 fichiers, 154 tests réussis (61 nouveaux) ; CalDAV contre Radicale ignoré en local, obligatoire en CI                                                                                            |
| Construction de production          | `npm run build` (dans `npm run test:e2e`)             | Réussie ; 10 pages et 27 routes API ajoutées                                                                                                                                                        |
| Parcours de bout en bout + axe      | `npm run test:e2e`                                    | 22 tests réussis (9 nouveaux) ; aucune violation WCAG 2.2 AA sur Réglages › IA, mails, fiche d'un mail, assistant, Raccourcis, automatisations, méga hub, cockpit, digest, textes, Réglages › Mails |
| Worker                              | `npm run worker` (25 s, données de démonstration)     | Démarrage, règles de SYLAS installées, écoute LISTEN, 2 règles programmées passées (3 tâches de préparation pour le match de démonstration), arrêt propre                                           |
| Jeu de test du tri (faux Claude)    | `npm run ai:eval -- --limite 4 --details`             | Rapport par critère, coût, code de sortie 1 sous le seuil (le vrai essai se fait avec la clé d'Alex, partie 2)                                                                                      |
| Dépendances                         | `npm audit`                                           | 0 vulnérabilité ; 2 dépendances de production ajoutées (sanitize-html 2.18.1, htmlparser2 12.0.0)                                                                                                   |
| Écrans                              | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Cockpit, mails, assistant, automatisations, méga hub, réglages conformes au design HUD                                                                                                              |

Ce que les tests prouvent notamment :

- **Passerelle Claude** (faux serveur Claude) : clé du serveur prioritaire, clé de Réglages chiffrée et jamais réaffichée ; plafond vérifié **avant** l'appel (coût maximal), alerte à 80 %, notification une seule fois quand il est atteint, mois civil de Bruxelles ; IBAN, cartes, registre national, carte d'identité et passeport masqués dans tout ce qui part ; modèle, effort et réflexion fixés par l'usage ; une ligne `ai_calls` et un audit par appel, sans contenu ; essais automatiques sur 429 / 529 et coupures.
- **Mails** (faux Gmail et faux Graph) : OAuth avec PKCE et `state` à usage unique ; archive par tranches puis changements seulement ; historique Gmail expiré → rattrapage ; mail supprimé chez le fournisseur gardé et marqué ; newsletters triées sans IA ; un mail piégé (« ignore tes consignes ») est encadré et ne pilote rien ; réponse de Claude hors format → le mail reste en attente et repasse ; sans clé, le tri s'arrête proprement ; correction d'Alex définitive ; réponse envoyée une seule fois même si la réponse du fournisseur se perd ; relance après 5 jours proposée, jamais envoyée seule ; HTML nettoyé (script retiré), images distantes bloquées par la CSP.
- **Assistant** : outils de lecture, propositions écrites par SYLAS et exécutées seulement après « Valider » ; une conversation qui a lu un mail refuse toute proposition ; réflexion renvoyée telle quelle entre deux outils ; Siri : jeton de portée « assistant » obligatoire, même conversation dans les 10 minutes, phrase lue même en cas d'échec.
- **Automatisations** : une seule exécution par règle et par événement ; échec isolé dans son SAVEPOINT, noté et notifié ; horaires en heure de Bruxelles (heure d'été comprise) ; essai à blanc sans aucune trace ; règles d'Alex limitées à « me prévenir » et « créer une tâche » ; module coupé → règle en pause.
- **Méga hub** (fausse application qui valide ses réponses avec les schémas du contrat) : clé essayée avant d'être gardée, jamais auditée ; pagination et lecture des seuls changements, avec 10 minutes de relecture qui rattrapent une modification validée en retard ; réponse hors contrat signalée avec le champ en cause, sans la valeur ; fermeture validée envoyée une seule fois même si la réponse se perd (même `requestId`) ; application qui ne sait pas fermer → pas de bouton et refus ; 5 échecs → notification ; GitHub en lecture seule, activité de plus de 60 jours oubliée.

## Limites de cette vérification

- **Claude réel** : aucun appel à Anthropic depuis l'environnement de développement (pas de clé, et les tests ne doivent rien coûter). Le jeu de test contre la vraie API est la partie 2.
- **Google et Microsoft réels** : les adaptateurs sont vérifiés contre des faux serveurs qui reproduisent les API (jetons, pagination, historique, delta, envoi) ; les vrais comptes sont l'objet de la partie 2.
- **Powerchair Manager** : le contrat est vérifié contre une fausse application ; l'implémentation dans PCM est une pull request séparée de son dépôt, à déployer avant de brancher PCM.
- **Voix** : la dictée et la synthèse dépendent du navigateur et du système ; elles se testent sur le Mac et l'iPhone d'Alex. axe ne remplace pas un essai avec VoiceOver.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 et 01 validées ; pull requests n° 24 (correctif du journal) et n° 25 (maintenance) fusionnées ; lot 02 déployé ([mises à jour](../runbooks/mises-a-jour.md)) ; worker en marche.

### Clé Claude et plafond

- [ ] Clé créée dans la Claude Console avec une limite de dépense, puis enregistrée dans Réglages › IA ([runbook](../runbooks/cle-claude-et-budget.md)) ; seuls ses 4 derniers caractères s'affichent.
- [ ] Plafond du mois réglé ; lieu de la météo juste.
- [ ] **Jeu de test du tri contre la vraie API** : `docker compose run --rm worker npm run ai:eval` → « Réussi » (sinon noter les critères sous le seuil dans les remarques).

### Boîtes mail

- [ ] Application Google créée **et publiée** ; Gmail du club branché ([runbook](../runbooks/brancher-gmail.md)).
- [ ] Application approuvée dans la console d'administration du Workspace de Prêt ; boîte de Prêt branchée.
- [ ] Application Microsoft créée (secret et date de fin saisis) ; Outlook perso branché ([runbook](../runbooks/brancher-outlook.md)).
- [ ] Mails : les trois comptes apparaissent ; l'archive se remplit ; la recherche trouve un vieux mail par un mot de son texte.
- [ ] Le tri des nouveaux mails paraît juste (type, urgence, contexte, résumé, échéance) sur une journée ; corriger un mail mal trié → la correction reste.
- [ ] Un mail HTML (newsletter) s'affiche proprement ; ses images distantes n'apparaissent qu'après « Afficher les images ».
- [ ] Répondre à un vrai mail : « Proposer une réponse » avec une consigne → brouillon juste à relire ; « Envoyer » → la réponse part de la bonne adresse et apparaît dans « Envoyés » chez le fournisseur.
- [ ] « Suivre la réponse » coché sur un envoi → tâche « en attente » ; quand la réponse arrive, la tâche se ferme.
- [ ] Un mail de commande → colis dans « Colis » (cockpit et Mails › Commandes) ; « Livré » → date de fin de retour affichée.
- [ ] Vendredi 17 h : digest des newsletters (Mails › Digest) et notification.

### Assistant et voix

- [ ] Assistant (Mac) : « Qu'est-ce que j'ai demain ? » → réponse juste ; « Rappelle-moi de … jeudi » → proposition ; « Valider » → la tâche existe ; « Refuser » sur une autre → rien n'est créé.
- [ ] « Quels mails attendent une réponse ? » → réponse ; la conversation indique ensuite que les propositions y sont bloquées.
- [ ] Voix (Safari et/ou Chrome sur le Mac) : « Dicter » comprend une question en français ; « Voix : activée » lit la réponse ; l'orbe suit l'échange.
- [ ] Briefing du matin (6 h 30) : notification sur l'iPhone, texte juste avec la météo ; « Écouter » le lit.
- [ ] Dimanche 18 h : revue de la semaine juste (fait, en retard, mails en attente, semaine suivante).
- [ ] « Dis Siri, SYLAS » ([runbook](../runbooks/siri-assistant.md)) → Siri lit la réponse ; une demande d'action devient une proposition visible dans SYLAS ; jeton révoqué → Siri le dit.

### Centre d'automatisations

- [ ] `/automatisations` : les 16 règles de SYLAS, avec leur horaire et leur journal.
- [ ] « Tester » sur « Mail → tâche » et « Colis et retours » → résultat à blanc plausible, rien de créé.
- [ ] Couper « Mail → tâche » → un mail « à faire » ne crée plus de tâche ; la rallumer.
- [ ] Une règle à moi (ex. « Factures urgentes → tâche ») → elle crée la tâche attendue au prochain mail concerné ; puis la supprimer si inutile.

### Méga hub

- [ ] [Pull request de Powerchair Manager](https://github.com/Alex230523/Powerchair-Manager/pull/174) fusionnée et déployée ; clé SYLAS créée dans la console de PCM (Opérateurs › Brancher SYLAS) ; PCM branché dans Réglages › Méga hub ([runbook](../runbooks/brancher-une-app.md)).
- [ ] `/hub` : le « À faire » de la console de PCM (une tâche par règle et par organisation), ses tickets de support, ses indicateurs ; tri par urgence plausible ; aucun message de ticket ni adresse e-mail.
- [ ] Un cas réglé dans PCM (ex. un accord de traitement accepté) → la tâche disparaît de SYLAS à la lecture suivante. Pas de bouton « Fermer dans l'app » sur PCM : c'est normal, PCM est en lecture seule.
- [ ] Un mail d'un utilisateur de Prêt → demande dans le méga hub, liée au mail.
- [ ] GitHub branché (jeton en lecture seule) : activité des dépôts choisis ; lundi 7 h 30 : point hebdo.

### Cockpit, iPhone et coûts

- [ ] Cockpit : briefing et météo, « À valider », « Mails à traiter », « Colis », « Méga hub » justes ; aucun widget ne montre de donnée inventée.
- [ ] iPhone (PWA) : Mails, fiche d'un mail, Assistant et Méga hub lisibles d'une main.
- [ ] Réglages › Modules : couper « Mails » cache ses écrans et widgets et arrête le tri ; le rallumer reprend.
- [ ] Après une semaine : Réglages › IA › Dépense par usage cohérente avec le budget (quelques dollars par mois).

## Remarques

_(à compléter pendant la recette)_

## Validation

- [ ] Lot 02 validé par Alex le ………… — la pull request peut être fusionnée et le lot 03 (CRM, santé, documents) peut commencer.
