# Recette du lot 03 — CRM, santé, documents

## 1. Vérifié automatiquement (3 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Radicale 3.5.10, Chrome for Testing 158), branche `lot-03-crm-sante-documents` :

| Contrôle                            | Commande                                                           | Résultat                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lint, mise en forme, types          | `npm run check`                                                    | Aucune erreur                                                                                                                                                                                                                                                                                                                                                |
| Tests unitaires                     | `npm test`                                                         | 22 fichiers, 202 tests réussis (36 nouveaux : vCard et CRM, posologie et créneaux de prise, type réel des fichiers, noms de fichiers, expirations, catégories de Paperless)                                                                                                                                                                                  |
| Migrations                          | `npm run db:migrate` ×2, `npm run db:status`                       | 0014 à 0016 appliquées ; la seconde exécution n'applique rien                                                                                                                                                                                                                                                                                                |
| Schéma d'authentification           | `npm run db:check-auth`                                            | Conforme à Better Auth 1.7.28                                                                                                                                                                                                                                                                                                                                |
| Données de démonstration            | `npm run demo:seed` sans clé, puis ×2 avec `SYLAS_ENCRYPTION_KEYS` | Sans clé : contacts, organisation, échanges et courses (santé et coffre sautés, le message le dit) ; avec la clé : deux traitements et une carte d'identité qui expire dans 20 jours ; la dernière exécution ne crée rien                                                                                                                                    |
| Tests d'intégration (PostgreSQL 18) | `npm run test:integration`                                         | 20 fichiers, 214 tests réussis (60 nouveaux), dont CalDAV et **CardDAV contre Radicale** (obligatoires en CI)                                                                                                                                                                                                                                                |
| Construction de production          | `npm run build` (dans `npm run test:e2e`)                          | Réussie ; 11 pages et 35 routes API ajoutées                                                                                                                                                                                                                                                                                                                 |
| Parcours de bout en bout + axe      | `npm run test:e2e`                                                 | 26 tests réussis (4 nouveaux), plus les captures ; aucune violation WCAG 2.2 AA sur Contacts, fiche d'une personne, organisations, anniversaires, Santé (fermée puis ouverte), Prises du jour, Liste de courses, Documents, fiche d'un document, cockpit, Réglages › Contacts, Documents et Raccourcis                                                       |
| Restauration de Paperless           | Essai local (PostgreSQL 16, restic simulé) ; CI (images du NAS)    | `init-db.sh` deux fois ; dump restauré dans une base sans le rôle `paperless` ; restauration réelle dans une base neuve, échangée en une transaction, qui défait un changement fait après la sauvegarde ; refus tant que Paperless est connecté ; dump abîmé ou refusé en cours de route → base actuelle intacte ; retour en arrière par le dump de sécurité |
| Scripts de sauvegarde               | `bash -n`                                                          | Syntaxe valide ; la CI les exécute dans l'image de sauvegarde (sauvegarde, test de restauration, restauration réelle de Paperless et retour en arrière)                                                                                                                                                                                                      |
| Dépendances                         | `npm audit`                                                        | 0 vulnérabilité ; aucune dépendance ajoutée                                                                                                                                                                                                                                                                                                                  |
| Écrans                              | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`)              | Contacts, organisations, anniversaires, Santé, Prises du jour, Liste de courses, Documents, Réglages › Contacts et Documents conformes au design HUD ; sur iPhone, la liste des documents garde l'expiration visible (colonnes secondaires masquées)                                                                                                         |

Ce que les tests prouvent notamment :

- **Contacts iCloud** (faux serveur CardDAV, et Radicale pour l'aller-retour complet) : le compte n'est gardé qu'après un essai réussi ; lecture par ETag, groupes ignorés ; une modification faite sur l'iPhone ne touche pas ce qui est propre au CRM ; une création ou une modification dans SYLAS part par une boîte d'envoi et ne change que la fiche, le reste de la vCard reste intact ; **conflit : la fiche d'iCloud gagne** et Alex est prévenu ; une réponse perdue ne crée pas de doublon ; 10 échecs → « en échec » puis « Réessayer » ; une personne propre à SYLAS ne part jamais vers iCloud ; carnet en lecture seule → changement refusé.
- **CRM** : historique des échanges (mails reçus et envoyés, rendez-vous, notes) sans compter la fiche d'Alex ; relations lues des deux côtés ; anniversaire et relance → une seule notification ; tâche « cadeau » trois semaines avant ; préparation d'un rendez-vous une heure avant ; le message proposé par Claude ne reçoit que le prénom, la relation et l'occasion.
- **Santé** : nom et consignes chiffrés, titre générique pour un médicament ; « C'est pris » confirme un créneau une seule fois et fait baisser le stock ; prise oubliée → une notification sans nom, plus rien après 3 heures ; stock bas → une tâche « Racheter » et une ligne de courses **une fois par épisode** ; rendez-vous dans l'agenda sous un titre neutre ; rappel de vaccin sans le nom du vaccin ; **rien en clair** dans la base, le journal, l'audit ni les notifications ; le briefing donne les heures sans les noms, sans passer par Claude ; la recherche de l'assistant ne rend jamais un élément de santé.
- **Documents** : le coffre chiffre fichier, nom et titre (titre « Document médical » pour la santé) ; un fichier qui n'est ni un PDF ni une image est refusé d'après ses octets, quel que soit son nom ; supprimer efface vraiment le fichier ; une tâche « Renouveler » par date d'expiration ; Paperless : jeton essayé avant d'être gardé, catégorie devinée sans écraser ce qu'Alex a choisi, documents supprimés repérés au contrôle complet, rebrancher relit tout (Paperless restauré seul), envoi d'une pièce jointe ou d'une photo suivi jusqu'au document, refus noté et notifié sans titre, fichier servi sans exposer le jeton, jeton refusé → « à réautoriser ».

## Limites de cette vérification

- **iCloud réel** : l'adaptateur CardDAV est vérifié contre un faux serveur et contre Radicale (même protocole) ; le vrai compte Apple est l'objet de la partie 2.
- **Paperless-ngx réel** : SYLAS est vérifié contre un faux Paperless qui reproduit son API version 10 (pagination, tâches, téléchargement) ; l'image Paperless elle-même (OCR, classement) ne tourne pas en CI. Sa base, sa sauvegarde et sa restauration, elles, y passent pour de vrai.
- **Notifications sur l'écran verrouillé** et Face ID : seulement sur l'iPhone d'Alex.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 02 validées ; lot 03 déployé ([mise à jour sur le NAS](../lots/LOT-03.md#mise-à-jour-sur-le-nas)) ; worker en marche.

### Contacts iCloud (dans les deux sens)

- [ ] Réglages › Contacts : compte iCloud branché avec un mot de passe pour app ([runbook](../runbooks/brancher-les-contacts-icloud.md)).
- [ ] Contacts : tes contacts iCloud apparaissent (nom, organisation, adresses, téléphones, anniversaires) ; les groupes iCloud n'apparaissent pas, c'est normal.
- [ ] Modifier un contact sur l'iPhone → la fiche change dans SYLAS dans les 15 minutes ; les étiquettes, la relance et les idées cadeaux du CRM restent.
- [ ] Créer une personne dans SYLAS (« dans iCloud ») → elle arrive sur l'iPhone dans la minute ; la modifier dans SYLAS → l'iPhone suit ; ses étiquettes et idées cadeaux n'apparaissent pas dans l'app Contacts.
- [ ] Une personne propre à SYLAS (case décochée) n'arrive jamais sur l'iPhone.
- [ ] Supprimer un contact d'essai dans SYLAS → il disparaît de l'iPhone ; la fiche reste archivée dans SYLAS.
- [ ] Modifier le même contact d'essai sur l'iPhone et dans SYLAS presque en même temps → la version d'iCloud gagne, une notification le dit.

### CRM

- [ ] Fiche d'une personne avec qui tu échanges des mails : l'historique montre les mails reçus et envoyés et les rendez-vous de l'agenda.
- [ ] Noter un échange (un appel) → il apparaît dans l'historique ; « sans nouvelles depuis » se met à jour.
- [ ] Une relance (ex. 30 jours) sur une personne → une notification quand le délai est passé.
- [ ] Anniversaire : notification le jour même ; tâche « cadeau » trois semaines avant, avec les idées cadeaux de la fiche.
- [ ] Rendez-vous de l'agenda avec une personne du CRM → préparation une heure avant (dernier échange, notes).
- [ ] « Proposer un message » pour prendre des nouvelles → texte juste ; rien ne part tout seul.
- [ ] Fiche d'un mail : expéditeur inconnu → « Ajouter aux contacts » ; connu → lien vers sa fiche.
- [ ] Organisations : la liste et les membres de chacune sont justes.

### Santé (zone protégée)

- [ ] `/sante` après plus de 10 minutes : rien ne s'affiche avant « Reconfirmer » (Face ID).
- [ ] Ajouter un complément (ex. vitamine) et un médicament (discret par défaut), avec horaires et stock.
- [ ] Une prise non confirmée après son heure : une notification **sans nom** sur l'iPhone verrouillé, une seule ; plus rien 3 heures après.
- [ ] `/sante/prises` sans Face ID : « C'est pris » confirme le créneau ; le stock baisse ; les noms ne s'affichent qu'après « Reconfirmer ».
- [ ] Stock sous le seuil : tâche « Racheter : … » (« Racheter un traitement (voir Santé) » pour un médicament discret) et ligne sur la liste de courses, une seule fois ; réapprovisionner, puis repasser sous le seuil → une nouvelle tâche.
- [ ] Rendez-vous médical → dans l'agenda sous un titre neutre ; soignant relié à sa fiche du CRM.
- [ ] Vaccin avec date de rappel → tâche le moment venu, sans le nom du vaccin.
- [ ] Briefing du matin : les heures de prise, jamais les noms ; l'assistant ne trouve rien de la zone santé.

### Liste de courses

- [ ] `/courses` sur l'iPhone : ajouter, cocher, retirer ; « Vider les cochés ».
- [ ] Cockpit : le nombre de choses à acheter.

### Documents et Paperless-ngx

- [ ] Secrets de Paperless créés et copiés dans Bitwarden ; profil `documents` démarré ; `https://<domaine>:8010` s'ouvre par Tailscale ([runbook](../runbooks/installer-paperless.md)) ; `COMPOSE_PROFILES=documents` décommenté dans `.env`.
- [ ] Compte administrateur de Paperless créé ; son jeton d'API → Réglages › Documents → « Brancher Paperless ».
- [ ] Un PDF déposé dans Paperless → sa fiche arrive dans Documents dans les 15 minutes (correspondant, type, étiquettes) ; « Ouvrir » l'affiche depuis SYLAS.
- [ ] Fiche d'un mail avec une facture en PDF → « Ranger » → « à ranger » puis « rangé » ; le document est dans Paperless, texte lu (OCR). « Ranger » n'apparaît qu'à côté d'un PDF ou d'une photo.
- [ ] Raccourci « Range ce ticket » (jeton de portée Documents) : la photo d'un ticket arrive dans Paperless.
- [ ] Coffre : ranger une carte d'identité (connexion récente) avec sa date d'expiration ; « Ouvrir » la montre ; après 10 minutes, elle ne s'ouvre plus sans reconfirmer.
- [ ] Un document qui expire dans moins de 30 jours → tâche « Renouveler : … », une seule fois ; cockpit « À ne pas oublier ».
- [ ] Un document de santé dans le coffre → « Document médical » dans la liste, la recherche et les tâches.

### Cockpit et briefing

- [ ] Cockpit : prises du jour (sans nom), anniversaires des 14 prochains jours, « À ne pas oublier » (documents, courses).
- [ ] Briefing du matin : les lignes de SYLAS après le texte de Claude (heures de prise, anniversaires, documents à renouveler).

### Sauvegardes

- [ ] La sauvegarde de la nuit dit « dump de … octets + Paperless » (cockpit › Système).
- [ ] `docker compose run --rm backup restore-test.sh` → « … Paperless : N table(s), M fichier(s) », M proche du nombre de documents de Paperless.
- [ ] Au prochain test trimestriel sur machine vierge, faire aussi l'étape Paperless ([tester la restauration](../runbooks/tester-la-restauration.md)).

### iPhone et accessibilité

- [ ] `/sante/prises`, `/courses`, Contacts et Documents lisibles d'une main sur l'iPhone (PWA).
- [ ] VoiceOver sur `/sante/prises` : le bouton « C'est pris : prises de 8 h » se lit et se déclenche.

## Remarques

_(à compléter pendant la recette)_

## Validation

- [ ] Lot 03 validé par Alex le ………… — la pull request peut être fusionnée et le lot 04 (Finances) peut commencer.
