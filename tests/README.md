# `tests`

| Dossier        | Commande                   | Base de données                                                         | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | -------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit/`        | `npm test`                 | Non                                                                     | Configuration, chiffrement, catalogues, planificateur, journal technique, CSP, outils HTTP, QR, migrations (fichiers), TOTP ; lot 1 : heures de Bruxelles, saisie rapide, répétitions, urgence, modèles, iCalendar, plan d'import Notion ; lot 2 : prix et client Claude, masquage, mails (adresses, MIME, HTML, tri), jeu de test du tri, horaires et règles, assistant, météo, contrat SYLAS, images Docker ; lot 3 : vCard et CRM, santé, documents ; lot 4 : montants et mois, empreinte, classement par Claude (décision, prompt, validation), paiements réguliers, rappels fiscaux ; lot 5 : sports et formats, envois de Health Auto Export (v1, v2, sommeil, unités), rotation, forme du jour, objectifs, records, médailles, habitudes (fréquences, séries, règles) ; lot 6 : pays, dates d'un voyage, photos par jour local et par ville, couverture, client Immich, fichiers et en-tête `Range` de la carte, objectifs et rythme, cadre de l'année, réservations (lecture validée, encadrement du mail), prompts du lot                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `integration/` | `npm run test:integration` | Oui : une base jetable `sylas_<sujet>_…` par fichier, supprimée ensuite | Migrations, journal sans trou, audit en ajout seul, éléments, liens, recherche française, sécurité du compte (Better Auth réel), notifications et push, santé du système, connecteurs, accès d'urgence ; lot 1 : tâches, agenda deux sens (faux serveur), CalDAV réel (Radicale), import Notion (fausse API) ; lot 2 : passerelle Claude et plafond, mails (faux Gmail et faux Graph), briefings, automatisations, assistant, méga hub (fausse application, faux GitHub) ; lot 3 : CRM et contacts (faux CardDAV, Radicale), santé, documents (faux Paperless) ; lot 4 : finances (faux Actual, fausse API Claude : branchement, lecture, catégories écrites, conflits, synchro bancaire, classement, avances, règles, lectures des écrans) et Actual réel (`actual.integration.ts` : vrai serveur et vraie bibliothèque) ; lot 5 : sport (envois d'Apple Santé, mesures chiffrées, arrivée et fusion, rotation, objectifs, médailles, records, matériel, forme du jour), Strava (faux Strava : branchement sans PKCE, cache de 7 jours, renouvellement, 429, débranchement avec révocation), habitudes et journal (coches, règles, journée photographiée, texte chiffré, import Notion) ; lot 6 : voyages (étapes, visites et pays, checklist, dépenses, carnet, faux Immich : branchement, lecture par curseur, vignettes, clé refusée, carte) et Hall of Fame (billets, réservation lue puis rangée d'un clic, trophées une seule fois, bucket list, objectifs, récap, idée du mois) |
| `e2e/`         | `npm run test:e2e`         | Oui : base jetable `sylas_e2e_…`                                        | Parcours complets dans Chrome avec un authentificateur WebAuthn virtuel, et contrôles axe (WCAG 2.2 AA) : `socle.spec.ts` (lots 0 et 1), `lot-02.spec.ts`, `lot-03.spec.ts`, `lot-04.spec.ts`, `captures.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `support/`     |                            |                                                                         | Bases jetables, codes TOTP (RFC 6238), réglages et lanceur des tests de bout en bout, remplaçant de `server-only`, faux serveur CalDAV en mémoire (`fake-calendar.ts`) ; lot 2 : faux Claude (`fake-anthropic.ts`), faux Gmail et Graph (`fake-mail.ts`), fausse application du contrat et faux GitHub (`fake-app.ts`), fausse Open-Meteo (`fake-weather.ts`), faux services des tests de bout en bout (`e2e-fakes.ts`) ; lot 3 : faux CardDAV (`fake-contacts.ts`), faux Paperless (`fake-paperless.ts`) ; lot 4 : faux Actual (`fake-actual.ts` : un budget en mémoire derrière le port du domaine, et l'API HTTP du serveur) ; lot 5 : faux Strava (`fake-strava.ts` : jetons, révocation, athlète, activités, limite de requêtes) ; lot 6 : faux Immich (`fake-immich.ts` : version, clés, recherche par curseur, vignettes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Les tests ne touchent **jamais** aux données de développement : `DATABASE_URL` ne sert qu'à créer et supprimer des bases jetables. L'utilisateur PostgreSQL doit pouvoir créer des bases (c'est le cas avec `npm run db:local`, `docker compose up -d` et la CI).

## Lancer

```bash
npm run check                                   # lint + types + unitaires
npm run test:integration                        # PostgreSQL local démarré
npm run test:e2e                                # construit SYLAS dans .next-e2e puis lance Chrome
SYLAS_E2E_SKIP_BUILD=1 npm run test:e2e         # relance sans reconstruire
SYLAS_E2E_CHROME=/usr/bin/google-chrome npm run test:e2e   # Chrome déjà installé (réseau filtré)
npm run test:e2e -- --headed                    # voir le navigateur
SYLAS_E2E_CAPTURES=/tmp/captures npm run test:e2e   # + captures d'écran des lots 1 à 4 (données de démonstration)
npm run test:e2e -- --project lot-2             # le parcours du lot 2 (le socle passe d'abord, il ouvre la session)
```

### Le serveur CalDAV de test (Radicale)

`tests/integration/caldav.integration.ts` lance un vrai serveur CalDAV libre pour vérifier l'adaptateur iCloud (découverte, ETag, réponses 412). Installation : `python3 -m pip install --user radicale==3.5.10`. Sans Radicale, ce fichier est sauté en local ; en CI, `SYLAS_TEST_CALDAV=1` le rend obligatoire.

## Les parcours de bout en bout

Sept projets Playwright, dans l'ordre (`playwright.config.ts`) : `socle` enregistre la session du propriétaire à la fin (`test-results/e2e-proprietaire.json`) ; `lot-2` à `lot-6` la reprennent (le lot 6 démarre son faux Immich lui-même ; avec `SYLAS_E2E_MAP_DIR=<dossier>`, il vérifie aussi la carte dessinée sur un fond posé) ; `captures` (seulement avec `SYLAS_E2E_CAPTURES`) remplit la base de démonstration et photographie les écrans. Avant Playwright, `tests/support/e2e-run.ts` crée la base jetable et démarre les **faux services** du lot 2 sur des ports fixes : Claude (3101, commandé à distance par le test : réponses préparées, compteur), Open-Meteo (3102) une application du contrat SYLAS qui se présente comme Powerchair Manager avec toutes les capacités, fermeture comprise (3103 ; le vrai PCM est en lecture seule), et, depuis le lot 4, l'API HTTP d'un serveur d'Actual Budget avec deux budgets fictifs (3104). Aucun appel ne sort de la machine.

Pas de worker pendant ces tests : quand un parcours a besoin de lui (tri, règles, synchronisation d'une application), le test appelle les mêmes fonctions du cœur que lui.

### `e2e/socle.spec.ts`

1. Sans compte, toute page mène à l'installation (axe).
2. L'installation refuse un mauvais jeton (les champs restent remplis), puis crée le compte ; le cockpit reste fermé.
3. Activation du TOTP : QR code, 10 codes de récupération, code calculé à partir du secret.
4. Ajout d'une passkey (authentificateur virtuel) : le cockpit s'ouvre, ses panneaux s'affichent (axe).
5. Palette ⌘K : ouvrir une page au clavier, retrouver « Réunion budget Tigerstorm » en tapant « reunion ».
6. Déconnexion puis reconnexion par passkey, sans email ni mot de passe.
7. Reconnexion par mot de passe : aucune session tant que le code TOTP n'est pas saisi.
8. Installation fermée (409), inscription publique coupée (404), requête d'un autre site refusée (403), santé publique sans donnée, en-têtes de sécurité.
9. Lot 1 · Tâches : saisie rapide française avec aperçu, vue Aujourd'hui, case à cocher, vues Faites et Par contexte (axe).
10. Lot 1 · Projets : création, tâche dans une rubrique, fiche de tâche, sous-tâche, échéance (axe).
11. Lot 1 · Agenda : événement créé dans SYLAS (en attente d'envoi), tâche placée dans un créneau avec le bouton « Planifier », tâche de préparation liée à l'événement (axe).
12. Lot 1 · Raccourci iOS : jeton affiché une fois, capture refusée sans jeton valide, capture rangée « à trier » (axe).
13. Lot 1 · Réglages de l'agenda et des tâches (axe).

### `e2e/lot-02.spec.ts`

1. Réglages › IA : clé Claude enregistrée chiffrée (jamais en clair en base, jamais réaffichée), plafond du mois (axe).
2. Mails : une boîte et trois mails ; le tri (deux par Claude, la newsletter par règle) ; les règles créent la tâche et le colis ; vues, recherche, colis marqué livré (axe).
3. Fiche d'un mail : HTML dans l'iframe isolée (script retiré, CSP `sandbox`, images bloquées), tri corrigé, brouillon proposé avec une consigne, « Suivre la réponse », « Envoyer » (axe).
4. Assistant : une demande devient une proposition écrite par SYLAS ; rien n'existe avant « Valider » ; la tâche est créée ensuite (axe).
5. « Dis Siri, SYLAS » : jeton de portée « assistant », refus d'un jeton inconnu avec une phrase à lire, réponse lue.
6. Automatisations : règles de SYLAS, essai à blanc, interrupteur, « Lancer maintenant » du briefing, règle à moi créée puis supprimée (axe).
7. Méga hub : clé refusée sans rien garder, Powerchair Manager branché, lecture, « Fermer dans l'app » envoyé puis tâche disparue (axe).
8. Cockpit : briefing avec la météo, mails à traiter, colis, méga hub (axe).
9. Digest, textes de SYLAS, Réglages › Mails (axe) ; aucune réponse préparée pour le faux Claude n'est restée inutilisée.

### `e2e/lot-03.spec.ts`

1. Contacts : une personne créée dans SYLAS, un échange noté, son anniversaire, son organisation (axe).
2. Santé : zone fermée sans connexion récente, complément ajouté, prise confirmée sans nom, stock bas sur la liste de courses (axe).
3. Documents : un PDF rangé dans le coffre chiffré, ouvert, puis « à renouveler » (axe).
4. Cockpit et réglages du lot 3 ; un élément sans fiche garde sa fiche générique (axe).

### `e2e/lot-04.spec.ts`

1. Réglages › Finances : mot de passe d'Actual refusé puis essayé, budgets listés, entité devinée, budget chiffré qui demande son mot de passe de chiffrement, un seul budget suivi (axe).
2. Lecture (le test joue le worker : `pullBudget` contre un budget en mémoire) et classement (`classifyPending` contre le faux Claude) : un posé seul, un proposé (au-dessus du plafond), un laissé à Alex ; patrimoine et graphique ; proposition acceptée, catégorie choisie à la main, boîte d'envoi vérifiée (axe).
3. Transactions : classement de Claude annulé, fiche ouverte depuis `/elements/<id>`, avance pour Tigerstorm et sa tâche liée (axe).
4. Revue du mois (paiements réguliers, dépassements), cockpit, date d'un accès bancaire notée (axe).

### `e2e/lot-05.spec.ts`

1. Jetons « Apple Santé » et « Sport » créés ; rotation A → B saisie, aujourd'hui jour d'entraînement, une compétence et sa première étape (axe).
2. Le matin : Health Auto Export envoie la nuit et les mesures (le jeton « Sport » est refusé), le test joue le worker (`checkReadiness`) : forme basse, notification sans chiffre, version allégée proposée sur Sport (axe).
3. À la salle : l'arrivée (le jeton « Apple Santé » est refusé) note la séance A à confirmer, une seconde arrivée est la même visite, « Séance faite » la confirme (axe).
4. Des chaussures par défaut, une course reçue d'Apple Santé qui s'y compte, corrigée sur sa fiche ; un entretien suivi ; un objectif de distance à 8 % (axe).
5. Santé › Mesures : fermé sans connexion récente, puis mesures déchiffrées ; en base, rien de lisible ; ouverture notée à l'audit (axe).
6. Habitudes : deux créées (dont une qui se coche seule après une séance), le test joue la règle (`autoHabits`) ; journal : coche, journée notée (séance, salle), humeur et texte enregistrés chiffrés, relus après rechargement (axe).
7. Cockpit (séance faite, journal écrit) ; Réglages › Sport : envois d'Apple Santé, application Strava enregistrée sans que le secret apparaisse, page d'autorisation de Strava simulée (portées, sans PKCE), accès refusé par Alex : rien n'est branché (axe).

## Écrire un test

- **Unitaire** pour toute fonction pure ; **intégration** dès qu'il y a du SQL ; **bout en bout** pour un parcours qu'Alex fera vraiment.
- Données fictives uniquement (`example.test`, noms inventés).
- Jamais d'appel réel à Claude, Google, Microsoft ou GitHub : les faux serveurs de `support/` vérifient ce que SYLAS envoie et répondent ce que le test prévoit.
- Un test d'intégration crée sa base dans `beforeAll` avec `createTestDatabase("sujet")` et la supprime dans `afterAll`.
- Tester aussi les refus (mauvais jeton, contexte inconnu, lien vers soi-même…), pas seulement le cas qui marche.
