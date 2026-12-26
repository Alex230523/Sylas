# Recette de la Communication V7 (étape 10D)

Faite le 23/12/2026 sur `main` (`4f13b2f`) et la branche `claude/v7-10d-recette`, avec des données fictives, une vraie base
PostgreSQL et de faux fournisseurs. **Aucun mail ni message réel n'est parti, aucun vrai compte n'a été lu.**

Lecture : **Testé** = implémenté, avec au moins un test automatique ; **À vérifier** = implémenté et testé sur un faux
service, jamais vu sur le vrai ; **Partiel** = une partie manque, nommée ; **Bloqué** = dépend d'un droit ou d'un geste
d'Alex ; **Non fait** = demandé par la V7, absent du code ; **Hors périmètre** = exclu par la V7 elle-même.

## Ce que la recette a trouvé et corrigé

| Défaut                                                                                                                          | Correction                                                                                      | Garde-fou                                                |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| La fiche d'une personne plantait dès qu'un rappel « Relations à entretenir » était actif (10C, déjà dans `main`)                | `cadenceLabel` déplacée de la carte (navigateur) vers `crm/touch-rules.ts`                      | `server-boundaries.test.ts`, `v7-recette`                |
| Ouvrir un mail faisait défiler toute la page : titre, objet et boutons passaient hors de l'écran                                | Aucun défilement vers le premier message ; pour un fil long, seule la colonne de lecture défile | `v7-recette`                                             |
| Sous 1 024 px, la lecture d'un mail n'avait plus de titre de premier niveau pour un lecteur d'écran                             | Le titre « Mails » reste lu, sans être affiché                                                  | `v7-recette` (cinq largeurs)                             |
| Sur téléphone, « Relationnelle » et « Géographique » se chevauchaient dans la fiche                                             | Texte plus petit, sans pictogramme, sous 520 px                                                 | `v7-recette`                                             |
| Préparer un rendez-vous : « Objectif enregistré. » disparaissait aussitôt, le formulaire étant recréé au rafraîchissement (10C) | Le formulaire reste en place                                                                    | `v7-relations`                                           |
| À 1 024 px, menu principal déplié, il restait 80 à 100 px pour lire un mail ou une conversation, coupés par le cadre            | De 1 024 à 1 279 px, une colonne à la fois : liste, puis lecture en pleine largeur avec retour  | `v7-recette` mesure les colonnes, plus seulement la page |
| Rien ne vérifiait que chaque page et chaque route privées portent leur contrôle d'accès (elles le portaient toutes)             | —                                                                                               | `server-boundaries.test.ts`                              |

## Matrice par fonctionnalité

### Messages

| Réf. | Fonction                                                                                                    | Résultat   | Preuve, ou ce qui manque                                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MSG2 | Fil durable, deux sens, aucun doublon, 500 messages, texte long, homonymes, deux comptes                    | À vérifier | `messages-threads.integration` ; relève réelle limitée à l'agent installé sur le Mac                                                                                                                                                                 |
| MSG3 | Groupes automatiques, quatrième groupe, exclusion qui tient au renommage, mode privé                        | À vérifier | `v7-recette.integration`, `messages-threads.integration`                                                                                                                                                                                             |
| MSG3 | Canaux Slack                                                                                                | Bloqué     | Droits `channels:read` et `groups:read` à accorder par Alex                                                                                                                                                                                          |
| MSG4 | Colonnes, poignées, thèmes, cinq largeurs                                                                   | Testé      | `v7-apparence`, `v7-recette`                                                                                                                                                                                                                         |
| MSG5 | Menu, projets réels, 22 catégories, favoris, épinglage, archivage                                           | Testé      | `v7-messages`, `messages-lecture.integration`, `v7-messages-alertes`                                                                                                                                                                                 |
| MSG5 | Messages enregistrés ; projets secondaires d'une conversation                                               | À vérifier | 15A (25/12) : `messages-enregistres.integration`, `v7-messages-enregistres` ; relève fictive                                                                                                                                                         |
| MSG5 | Tri, regroupement, choix du compte ; « Associer cette conversation à… » ; « Communication » dans un projet  | À vérifier | 15B (25/12) : `messages-classement` (unitaire, intégration), `v7-messages-classement` ; seuils jamais éprouvés sur de vraies conversations                                                                                                           |
| MSG5 | Plusieurs valeurs par filtre, filtres actifs retirables, résumé qui les suit                                | À vérifier | 16B (25/12) : `messages-menu` (unitaire), `v7-messages-filtres`                                                                                                                                                                                      |
| MSG5 | Suppression « pour moi / pour tous »                                                                        | Écarté     | Choix d'Alex le 26/12/2026 : étape passée                                                                                                                                                                                                            |
| MSG6 | Résumé par fil, lot figé, repère, filtres, marquage limité au lot, message supprimé retiré                  | Testé      | `messages-resume.integration`, `v7-messages-resume`, `v7-recette.integration`                                                                                                                                                                        |
| MSG6 | Demandes, changements, décisions et dates avec leurs messages ; « Rattraper » et dix non-lus                | À vérifier | 17A (26/12) : `engagements-points` (unitaire), `messages-rattraper.integration`, `v7-messages-rattraper` ; règles jamais éprouvées sur de vraies conversations                                                                                       |
| MSG6 | Synthèse rédigée en prose                                                                                   | Non fait   | Demanderait une IA autorisée pour les messages (décision d'Alex) ; les règles citent et comparent, elles ne rédigent pas                                                                                                                             |
| MSG7 | Conversation en bulles, jours, nouveaux messages, recherche, Infos                                          | Testé      | `v7-messages`                                                                                                                                                                                                                                        |
| MSG7 | Citations liées au message d'origine ; filtres d'un groupe                                                  | À vérifier | 15A (25/12) : mêmes tests ; mentions, administrateurs et sondages ne sont pas transmis par la relève : l'écran le dit                                                                                                                                |
| MSG7 | Conversations privées de Slack, avec leurs fils de réponses                                                 | À vérifier | 16A (25/12) : `slack-conversations.integration`, `v7-slack` ; fausse API, jamais vu avec le vrai espace Slack                                                                                                                                        |
| MSG7 | Portrait composé d'un groupe (MSG5, MSG7)                                                                   | À vérifier | 16B (25/12) : `messages-portraits.integration`, `v7-messages-filtres` ; initiales de ceux qui ont écrit récemment : ni photo, ni membres, ni effectif transmis par les sources                                                                       |
| MSG8 | Lecture synchronisée ; rien depuis un résumé ou un aperçu                                                   | À vérifier | Relève 2.1 (24/12) : `v7-releve` (vrai programme, faux Beeper) ; reste `agent.py update` puis `ecriture` sur le Mac                                                                                                                                  |
| MSG9 | Réponse : brouillon par fil, un seul envoi, vérification, réessai                                           | À vérifier | Idem : `v7-releve`, `messages-reponse.integration` ; un essai réel par compte pendant `ecriture`                                                                                                                                                     |
| MSG9 | Alertes par règle, tranquillité, gestes, état des plateformes                                               | À vérifier | `messages-alertes.integration`, `v7-messages-alertes` ; jamais essayé sur l'iPhone d'Alex                                                                                                                                                            |
| MSG9 | Photos, vocaux (2× au plus) et fichiers à la demande ; galerie par conversation avec filtres                | À vérifier | Relève 2.2 (24/12) : `v7-messages-medias` (vrai programme, faux Beeper), `messages-medias.integration` ; jamais vu avec le vrai Beeper ni sur iPhone                                                                                                 |
| MSG9 | Recherche de fichiers dans Mails, Messages et Documents ; pièce d'une conversation rangée après validation  | À vérifier | 12B (24/12) : `recherche-fichiers.integration`, `v7-fichiers` ; jamais vu avec de vrais comptes ; contenu des pièces non cherché ; le rangement d'une pièce de mail ne demande ni titre ni projet                                                    |
| MSG9 | Promesses, changements de programme, décisions du groupe                                                    | À vérifier | 12C (24/12) : `engagements-detect`, `engagements.integration`, `v7-engagements` ; critères « promesse répétée par mail » et « changement de salle puis annulation » joués sur données fictives ; règles jamais éprouvées sur de vraies conversations |
| MSG9 | Transcription locale des vocaux ; vocaux lus par « Rattraper », le résumé, les décisions et les engagements | À vérifier | 17B (26/12) : `messages-transcripts` (unitaire, intégration), `v7-messages-medias`, contrôle CI « Transcription locale des vocaux » (vrai moteur, vrai modèle, voix de synthèse) ; jamais essayé sur de vraies voix ni sur le Mac d'Alex             |
| MSG9 | Traduction, envoi de pièces et mentions                                                                     | Non fait   | Aucun moteur local de traduction n'est installé ; l'envoi de pièces demande l'écriture dans Beeper                                                                                                                                                   |

### Contacts

| Réf. | Fonction                                                                                                               | Résultat   | Preuve, ou ce qui manque                                                                                                                                                         |
| ---- | ---------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1   | Identités, mentions, relations datées, vCard gardée intacte                                                            | À vérifier | `crm`, `contacts-*` (intégration) ; écriture iCloud réelle non essayée                                                                                                           |
| C3   | Annuaire, recherche tolérante, listes, sélection, quatre formats d'export                                              | Testé      | `v7-annuaire`, `contacts-annuaire` ; vide et 5 000 fiches : `v7-recette.integration`, chaque lecture sous 3 s                                                                    |
| C4   | Fiche à trois vues, onglets, voisins                                                                                   | Testé      | `v7-annuaire`, `v7-recette`, `v7-contacts-details`, `v7-contacts-photos`, `v7-contacts-liens` ; données fictives : les rapprochements n'ont pas tourné sur les vraies opérations |
| C5   | Conversations et derniers mails de la fiche, appels                                                                    | Testé      | `v7-fiche-flottante` ; l'historique d'appels n'est relevé par aucune source                                                                                                      |
| C6   | Activité, dernière rencontre, « Je l'ai croisé »                                                                       | Testé      | `v7-contacts-activite`, `v7-agenda-participants`                                                                                                                                 |
| C7   | Organisations suivies, affiliations datées                                                                             | Partiel    | `v7-annuaire` ; manquent les finances publiques (contrôle mensuel) et les actualités                                                                                             |
| C8   | File « À compléter », sourcée et annulable ; rien vers iCloud sans validation                                          | À vérifier | `contacts-a-completer.integration`, `v7-a-completer` ; jamais passée sur le vrai carnet                                                                                          |
| C9   | Adresses, carte par pays puis ville, contacts d'un voyage                                                              | Partiel    | `v7-carte` ; manquent quartier, regroupement par zoom et géocodage (décision d'Alex : coût)                                                                                      |
| C10  | Mon réseau, « Pourquoi ici ? », proximité choisie, Organiser, questions concrètes, tes groupes, organisations, filtres | À vérifier | 16C (25/12), 16E et 16F (26/12) : `v7-reseau`, `contacts-reseau.integration`, `crm-reseau` (unitaire) ; seuils des questions et glisser au doigt jamais éprouvés en vrai         |
| C11  | Qui connaît qui, arbre, compétences, Évolution                                                                         | Testé      | `v7-chemins`, `v7-evolution`, parcours de référence ; pas de contrôle des boucles lors d'une fusion de fiches                                                                    |
| C12  | Relations à entretenir, cadeaux, changements, préparer un rendez-vous                                                  | Testé      | `v7-relations`, `contacts-relations.integration`, parcours de référence                                                                                                          |
| —    | Import Excel, CSV ou vCard (demandé par Alex le 22/12, absent de la V7)                                                | À vérifier | 16D (25/12) : `crm-import` (unitaire), `contacts-import` (intégration, bout en bout) ; fichiers fictifs, exports réels de Google et d'Outlook non essayés                        |

### Mails

| Réf. | Fonction                                                                                  | Résultat   | Preuve, ou ce qui manque                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M4   | Thèmes, fond, transparence, menu, colonnes                                                | Testé      | `v7-apparence`, `v7-recette`                                                                                                                                                                                                                                                                      |
| M5   | Vues, projets réels, 22 catégories ; projet renommé, homonyme, archivé, aucun projet      | Testé      | `v7-mails`, `v7-recette.integration`, `v7-mails-regles` (règles par fil, adresse, domaine) ; `v7-mails-important` (suggestions avec motif, Valider ou Ignorer)                                                                                                                                    |
| M6   | Liste par conversation, sélection, clic droit sans ouvrir, mise en attente                | Testé      | `v7-mails-gestion`, `v7-recette`, `v7-mails-regles` (tous les résultats, se désabonner, spam, bloquer) ; jamais sur un vrai compte                                                                                                                                                                |
| M7   | Lecture synchronisée, annulation 20 s, file durable                                       | À vérifier | `mails-lecture.integration`, `mails-gestion.integration` ; faux Gmail et faux Graph seulement                                                                                                                                                                                                     |
| M8   | Fiche flottante ; la lecture ne bouge pas ; homonymes jamais choisis                      | Testé      | `v7-fiche-flottante`, `v7-recette` ; statistiques de relation dans la fiche complète (`v7-contacts-details`)                                                                                                                                                                                      |
| M10  | Assistant de rédaction, FR, EN et NL, texte sensible jamais envoyé                        | À vérifier | `v7-redaction-assistant`, `v7-mails-style`, `writing-style.integration` (style par projet et relation, lu dans les mails envoyés seulement) ; autres zones de texte : [EDITEURS.md](EDITEURS.md)                                                                                                  |
| M11  | Rédaction, bouton de bout en bout, capacités, signatures, versions, contrôles avant envoi | À vérifier | `v7-mails-redaction`, `-enrichi`, `-reponses`, `mails-redaction.integration` ; pièce Outlook de 7 Mo par morceaux et signature mise en forme essayées sur les faux services ; logo dans une signature (17C, 26/12) : `v7-mails-style`, faux Gmail et Outlook, jamais vu chez un vrai destinataire |
| M12  | En attente de réponse, réponse vue ailleurs, une seule clôture depuis deux fenêtres       | À vérifier | `mails-suivis.integration`, `v7-suivis`, `v7-recette.integration`                                                                                                                                                                                                                                 |
| M12  | Transformer en…, recherche, Aujourd'hui › À traiter                                       | Testé      | `v7-transformer`, `v7-recherche`                                                                                                                                                                                                                                                                  |

## Contrôles croisés

| Critère                                                                                                                                    | Résultat                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Parcours de référence : annuaire filtré → fiche → rencontre → groupe → mail → même contact → connaissance commune → deux périodes → rappel | Réussi (`v7-recette`)                                       |
| 16 écrans à 1 440, 1 280, 1 024, 768 et 390 px : rien ne déborde, aucune colonne coupée                                                    | Réussi                                                      |
| Les mêmes à 640 px CSS (zoom de 200 % sur 1 280 px)                                                                                        | Réussi ; zoom du navigateur lui-même non essayé             |
| WCAG 2.2 AA (axe) à 1 440 et 390 px, puis en thème sombre avec mouvement réduit                                                            | Réussi ; axe ne voit pas tout, aucun lecteur d'écran essayé |
| Nom très long, objet absent, lien sans espace, mail HTML large                                                                             | Réussi                                                      |
| Sans session, adresse directe : aucun nom, aucun contenu                                                                                   | Réussi                                                      |
| Un proche : aucun droit de lecture en base sur mails, messages, contacts, agenda privé, dépenses                                           | Réussi (`v7-recette.integration`)                           |

## Limites par source

Rien de ce qui suit n'a été vérifié sur un vrai compte pendant la V7.

| Source                                            | Ce que le code fait (faux service)                                         | Ce qui reste à vérifier ou à accorder                                                                     |
| ------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Gmail                                             | Lire, classer, archiver, corbeille, étoile, envoyer en HTML et avec pièces | Un premier envoi à soi-même ; secret OAuth à renouveler par Alex dans les réglages sécurisés              |
| Outlook                                           | Idem                                                                       | Idem ; une pièce de plus de 3 Mo (18 Mo en tout)                                                          |
| WhatsApp, Messenger, Instagram, LinkedIn (Beeper) | Lire dans les deux sens, groupes, marquer lu, envoyer                      | Seule l'ancienne relève (18/12) a été vue sur le Mac ; lancer `agent.py update`, puis `agent.py ecriture` |
| Slack                                             | Messages privés et mentions, en lecture seule                              | Canaux : `channels:read`, `groups:read` ; envoi : `chat:write`                                            |
| iCloud Contacts                                   | Lire et écrire en gardant les champs inconnus                              | Une première modification validée, puis sa relecture sur l'iPhone                                         |
| Agenda (iCloud, Google)                           | Invités lus, présence notée dans SYLAS seulement                           | De vraies invitations                                                                                     |
| Actual                                            | Relier une dépense déjà relevée                                            | Une vraie dépense                                                                                         |
| iPhone                                            | Notifications discrètes, gestes, écrans à 390 px                           | L'appareil lui-même ; clavier ouvert dans une conversation                                                |

## Écarts visuels encore visibles

- Le style Givre ([ADR 0057](../decisions/0057-style-givre.md)) a remplacé le rail anthracite et le grand cadre de MAIL 1 et
  CONTACT 7 : c'est un choix d'Alex, pas un oubli.
- Portraits : la photo choisie sur la fiche ou celle d'iCloud (`v7-contacts-photos`) ; sinon les initiales. Les groupes gardent la
  mosaïque d'initiales, et une photo qu'iCloud ne donne que par adresse n'est pas téléchargée.
- Mon réseau : au zoom de départ, les noms des couronnes sont très petits, illisibles sur téléphone. Le zoom et la liste
  équivalente sous la carte les donnent.
- Messages sur téléphone : le menu complet précède les conversations ; « Masquer le menu » le replie et s'en souvient.
- À 1 280 px avec le menu principal déplié, la lecture reste étroite (environ 320 px) ; replier ce menu lui rend 160 px.
- MAIL 4 : le glisser depuis la palette n'existe pas ; les mouvements n'ont pas été comparés à la vidéo.

## Commandes

```bash
npm run check
npm run test:integration
npm run test:e2e
SYLAS_E2E_CAPTURES=/tmp/captures npm run test:e2e -- --project v7-recette
```

Résultats du 23/12/2026 : `check` 1 099 tests unitaires sur 1 099, plus lint, mise en forme et types ; intégration 991 sur 991 ;
parcours navigateur 289 sur 289.

Les captures (fictives) ne sont pas dans le dépôt : la dernière commande les refait. Les images de référence non plus.

## Pour finir la V7

1. **Alex** : déployer, lancer `agent.py update` puis `agent.py ecriture` sur le Mac (relève 2.2, prête depuis le 24/12), accorder les droits Slack, renouveler le secret Google
   (la production est à l'étape 07).
2. **Ensuite, un essai réel par source**, un message ou un mail à soi-même à la fois.
3. **À choisir** : les lignes « Non fait » et « Partiel » ci-dessus. Mails M5 et M6 complétés le 24/12 (étapes 11A et 11B).
