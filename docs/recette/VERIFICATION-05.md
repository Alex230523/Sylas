# Recette du lot 05 — Sport et journal

## 1. Vérifié automatiquement (3 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing), branche `lot-05-sport-journal` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                                                                                                                                           |
| Tests unitaires                           | `npm test`                                            | 25 fichiers, 238 tests réussis (22 nouveaux : sports et formats, envois de Health Auto Export en v1 et v2, nuit comptée au jour du réveil, unités, rotation, forme du jour, objectifs, courses, records, médailles, volume par semaine ; fréquences, séries et règles des habitudes)                                                    |
| Migrations                                | `npm run db:migrate` ×2                               | 0018 et 0019 appliquées ; la seconde exécution n'applique rien                                                                                                                                                                                                                                                                          |
| Données de démonstration                  | `npm run demo:seed` ×2 (avec `SYLAS_ENCRYPTION_KEYS`) | Rotation A/B/C, 17 séances reçues par le vrai code d'Apple Santé (les 9 séances de salle prennent la rotation), vélo avec un entretien bientôt dû, chaussures, deux objectifs, une compétence, trois habitudes cochées, 66 mesures chiffrées, forme « moyenne » (nuit courte), six jours de journal ; la seconde exécution ne crée rien |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 26 fichiers, 273 tests réussis (30 nouveaux : `sport.integration.ts`, `strava.integration.ts` contre un faux Strava, `journal-habitudes.integration.ts`)                                                                                                                                                                                |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)             | Réussie ; 10 pages et 29 routes API ajoutées, le journal technique déplacé sous Réglages › Journaux                                                                                                                                                                                                                                     |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 38 tests réussis (7 nouveaux) ; aucune violation WCAG 2.2 AA sur Sport, Séances, fiche d'une séance, Plan, Progrès, Matériel, Santé › Mesures, Journal, Habitudes, Réglages › Sport (avant et après un refus de Strava), cockpit                                                                                                        |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Sport, Séances, Plan, Progrès, Matériel, Réglages › Sport, Santé › Mesures, Journal et Habitudes conformes au design HUD ; sur iPhone, les panneaux s'empilent et la bande d'humeur passe sur trois lignes de dix jours. Relevé et corrigé au passage : « série de 1 jours » (désormais accordé), en-tête resté à « LOT 4 »             |
| Dépendances                               | `npm audit --omit=dev`                                | Aucune nouvelle dépendance ; 0 vulnérabilité dans ce qui part en production                                                                                                                                                                                                                                                             |
| Intégration continue (pull request n° 30) | GitHub Actions                                        | Trois jobs verts (run 47096179234) : vérifications (lint, types, tests unitaires et d'intégration, migrations, construction), bout en bout (Playwright), images Docker avec sauvegarde et test de restauration                                                                                                                          |

Ce que les tests prouvent notamment :

- **Apple Santé** : un envoi range séances et mesures en une transaction ; un renvoi ne crée pas de doublon et ne met à jour que ce qui a changé ; les corrections d'Alex restent ; une séance retirée ne revient pas ; **les mesures ne sont jamais en clair en base**, et ni la valeur ni le nom d'origine d'une séance n'entrent dans le journal d'événements ; chaque jeton n'ouvre que sa porte (« Apple Santé », « Sport », « Capture »).
- **Salle** : l'arrivée note la séance suivante de la rotation, une seule fois par visite ; la séance de la montre la confirme (fusion), la rotation avance ; confirmée à la main, elle compte ; écartée, elle ne fait pas avancer la rotation ; une séance de musculation reçue sans arrivée prend la rotation (une par jour).
- **Forme du jour** : calculée depuis les mesures chiffrées (nuit courte, VFC en baisse) ; une seule notification par jour, **sans aucun chiffre ni mot de santé** ; rien quand la règle est coupée ; la ligne du briefing est ajoutée hors de Claude.
- **Progrès** : objectif atteint, médaille gagnée et record noté, chacun notifié une fois ; une séance ancienne (import d'un historique) met tout à jour sans rien notifier.
- **Matériel** : kilomètres comptés sur les séances (le vélo par défaut reçoit la sortie) ; une seule tâche d'entretien à l'intervalle, et la cocher remet le compteur à zéro.
- **Strava** : application d'Alex sans secret dans l'audit ; autorisation sans PKCE, portées séparées par des virgules ; sans la lecture des activités, l'accès donné est retiré aussitôt ; jetons chiffrés ; **activités des 7 derniers jours seulement, jamais un élément**, rien de leur contenu dans le journal d'événements ; matériel relu une fois par jour ; jeton renouvelé ; purge à 7 jours même sans synchronisation ; refus de Strava → « à réautoriser » ; limite de requêtes → panne passagère ; débranchement : accès retiré chez Strava, connecteur et cache effacés ; changement d'adresse de l'API aux dates de Strava.
- **Habitudes** : fréquences, séries (jours ou semaines), réussite ; on ne coche ni l'avenir ni plus de 60 jours en arrière ; une habitude se coche seule quand sa règle est remplie, **jamais par-dessus une coche d'Alex** ; l'import de Notion est rejouable et n'écrase rien.
- **Journal** : la journée rassemble rendez-vous, lieux (arrivées comprises), séances faites, tâches faites et habitudes ; elle est photographiée et chiffrée à la première écriture ou le soir ; **texte chiffré**, humeur en clair ; rappel du soir sans contenu, une fois ; pas de journal d'un jour à venir.

## Limites de cette vérification

- **Health Auto Export réel** : SYLAS est vérifié contre des envois au format documenté de l'app (v1 et v2) ; le premier envoi réel de l'iPhone d'Alex reste à voir (partie 2).
- **Strava réel** : vérifié contre un faux Strava qui reproduit ses jetons, ses erreurs et sa révocation ; la page d'autorisation de Strava est simulée dans le parcours de bout en bout. Le vrai branchement demande l'abonnement Strava du développeur.
- **Raccourci « Arrivée »** : la géolocalisation d'iOS ne se teste qu'avec l'iPhone, à la salle.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 04 validées ; lot 05 déployé ([mise à jour sur le NAS](../lots/LOT-05.md#mise-à-jour-sur-le-nas)) ; worker en marche.

### Apple Santé

- [ ] Jeton « Apple Santé » créé et rangé dans Bitwarden ; deux automatisations dans Health Auto Export (séances, mesures) ([runbook](../runbooks/brancher-apple-sante.md)).
- [ ] **Export** à la main : Réglages › Sport montre l'envoi ; Sport › Séances, les séances de la semaine, source « Apple Santé », sans doublon après un second export.
- [ ] Santé › Mesures (après Face ID) : sommeil, VFC, pouls au repos, pas et poids plausibles (comparer avec l'app Santé).
- [ ] Le lendemain matin, sans rien faire : les mesures de la nuit arrivent après le déverrouillage (widget « Automations » sur l'écran d'accueil).

### La salle

- [ ] Rotation saisie dans Sport › Plan (A, B, C, D, avec leur version allégée) ; jours d'entraînement cochés.
- [ ] Raccourci « Arrivée » créé ([runbook](../runbooks/raccourci-basic-fit.md)) ; à l'arrivée à la Basic-Fit, la notification annonce la bonne séance.
- [ ] Après la séance, celle de la montre la confirme seule (Sport : « Séance du jour faite ») ; la séance suivante est la bonne.
- [ ] Un jour sans montre : « Séance faite » depuis le cockpit sur l'iPhone.

### Forme du jour

- [ ] Après une nuit courte, un jour d'entraînement : une notification « Séance du jour : version allégée proposée », **sans chiffre ni mot de santé** sur l'écran verrouillé ; Sport montre la version allégée.
- [ ] Le briefing du matin dit la séance prévue.

### Progrès et matériel

- [ ] Un objectif (par exemple des kilomètres de course sur l'année) et une course datée ; les barres sont justes.
- [ ] Vélo et chaussures avec leur compteur actuel ; un entretien suivi (chaîne) ; la tâche arrive à l'intervalle, la cocher remet à zéro.
- [ ] Les médailles et records des premières semaines semblent justes.

### Strava (facultatif)

- [ ] Abonnement Strava du développeur ; application créée, domaine de retour exact ([runbook](../runbooks/brancher-strava.md)).
- [ ] Brancher : les activités des 7 derniers jours apparaissent sur Sport, « dans ton journal » pour celles venues d'Apple Santé ; le compteur du vélo Strava s'affiche dans Matériel.
- [ ] Débrancher : SYLAS disparaît de strava.com → Mes applications ; plus rien de Strava dans SYLAS.

### Habitudes et journal

- [ ] Import du Habits Tracker (essai puis `--appliquer`) ; les habitudes et leurs séries sont justes ([runbook](../runbooks/importer-depuis-notion.md)).
- [ ] Fréquences réglées ; une habitude « Bouger » reliée aux séances se coche seule le soir d'une séance.
- [ ] À 21 h 30, si rien n'est écrit : la notification « Ton journal du jour t'attend », sans contenu ; le journal du jour montre rendez-vous, salle et séance.
- [ ] Écrire quelques lignes et une humeur sur l'iPhone ; les relire le lendemain dans `/journal/<jour>`.
- [ ] Réglages › Journaux : le journal technique de SYLAS est là ; le panneau du cockpit s'appelle « Événements ».

Signature d'Alex : ……………………… Date : ………………
