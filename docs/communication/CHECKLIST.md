# Checklist V7 par exigence

Tenue à chaque étape. **Existe** = déjà dans `main` et à préserver ; **Partiel** = une base existe, à compléter ;
**Absent** ; **Bloqué** = dépend d'un droit ou d'une action d'Alex (motif donné). La colonne « Étape » renvoie au
tableau de [README.md](README.md). État de départ relevé le 21/12/2026 sur `2ce8837` ([audit](AUDIT-01.md)).

Une exigence n'est cochée « Fait » qu'avec sa preuve (test, capture ou vérification sur le Mac), jamais parce que son
code existe.

## Messagerie (MSG)

| Réf.  | Exigence                                                                                                                    | État de départ                                   | Étape |
| ----- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----- |
| MSG1  | Matrice des capacités par source et compte (lecture, envoi, groupes, historique, lecture, médias…)                          | Fait (code) ; mesures réelles à faire sur le Mac | 01    |
| MSG2  | Fil durable : identité stable par propriétaire, connecteur, compte, conversation native                                     | Absent                                           | 02    |
| MSG2  | Messages : référence distante, auteur, sens entrant / sortant, révisions, réponse citée, ordre stable                       | Absent                                           | 02    |
| MSG2  | Contrat de relève versionné, compatible avec l'agent 2.0, références stables transmises                                     | Absent (empreinte opaque seule)                  | 02    |
| MSG2  | Textes longs non tronqués en silence (aujourd'hui 4 000 caractères des deux côtés)                                          | Absent                                           | 02    |
| MSG2  | Migration réversible, « À rattacher » pour l'ambigu, partage manuel préservé                                                | Absent                                           | 02    |
| MSG2  | Curseurs durables nouveautés / archives, déduplication, modifications et suppressions répercutées                           | Partiel (curseur par compte, empreintes)         | 02    |
| MSG2  | Portée réelle affichée (historique partiel, relais hors ligne, dernière synchronisation)                                    | Partiel (état du relais)                         | 02    |
| MSG3  | Groupes et canaux intégrés automatiquement sur les comptes activés, sans adhésion forcée                                    | Absent (`chatType=single`)                       | 02    |
| MSG3  | Réglages › Messages › Groupes et canaux : inventaire, exclusions persistantes, couverture                                   | Absent                                           | 02    |
| MSG3  | Mode privé par conversation (exclu des synthèses, recherche, aperçus, notifications)                                        | Absent                                           | 02    |
| MSG3  | Aucun contenu ni jeton dans les journaux ; notifications discrètes ; arrêt du module partout                                | Existe (à préserver)                             | —     |
| MSG4  | Grille MESSAGERIE 1 (72 / 224 / 352 / 792 à 1 440 px), poignées, replis, 390 px                                             | Absent                                           | 03    |
| MSG4  | Bulles bleues sortantes, grises entrantes, typographie et mouvements de la V7, thème sombre                                 | Absent                                           | 03    |
| MSG5  | Menu : Résumé, Conversations, Non lus, À répondre, Mentions, Groupes, Favoris ; plateformes, projets, catégories, épinglées | Partiel (filtres réseau, contact, à répondre)    | 04    |
| MSG5  | Projets réels seulement, projet principal et secondaires par fil, suggestion à valider                                      | Partiel (casquette par échange)                  | 04    |
| MSG5  | Les 22 catégories partagées avec Mails, mêmes identifiants                                                                  | Absent                                           | 04    |
| MSG5  | Liste : une ligne par fil, recherche, tri, regroupement, filtres combinés, clic droit sans ouvrir                           | Partiel (regroupement par conversation)          | 04    |
| MSG5  | Archivage, suppression « pour moi / pour tous » avec portée, annulation 20 s, Messages enregistrés, En attente de réponse   | Absent                                           | 04    |
| MSG5  | « Communication » dans la fiche projet (Mails, Discussions, Groupes)                                                        | Absent                                           | 04    |
| MSG6  | Résumé « Derniers messages reçus » depuis la dernière consultation, lot figé, cartes par fil                                | Absent                                           | 05    |
| MSG6  | Vingt éléments repérés, extraits liés, « Résumer les non-lus », « Rattraper », marquage lu limité au lot                    | Absent                                           | 05    |
| MSG7  | Fil ouvert : en-tête, bulles, jours, « Nouveaux messages », médias, réactions, citations, défilement                        | Absent                                           | 05    |
| MSG7  | Infos du groupe en fenêtre modale (seulement sur le bouton), filtres du groupe, menu des bulles                             | Absent                                           | 05    |
| MSG8  | Lecture synchronisée dans les deux sens ; rien depuis un aperçu, un résumé ou un clic droit                                 | Absent (aucune écriture de lecture)              | 05    |
| MSG9  | Éditeur au bas du fil, brouillon par fil, envoi vérifié ou « Copier » / « Ouvrir dans… »                                    | Absent (SYLAS n'envoie rien)                     | 07    |
| MSG9  | Vocaux (vitesses ≤ 2×, transcription locale), galerie, recherche de fichiers, traduction                                    | Absent                                           | 07    |
| MSG9  | Changements de programme, « Ce que j'ai promis », Décisions du groupe                                                       | Absent                                           | 07–10 |
| MSG9  | Notifications par règles, périodes de tranquillité, réponse iPhone, gestes                                                  | Partiel (une alerte groupée sans extrait)        | 09    |
| MSG9  | Réglages › Messages : tableau par plateforme et compte, Actualiser, Réessayer, Vérifier                                     | Partiel (état de la relève par compte)           | 09    |
| MSG10 | Tests de réception (30 messages, 500 messages, Slack, six messages 10 h → 11 h, captures à 5 largeurs)                      | Absent                                           | 10    |

## Contacts (C)

| Réf. | Exigence                                                                                                    | État de départ                                                                         | Étape   |
| ---- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------- |
| C1   | Identifiants internes stables (personnes, organisations, mentions, identités par plateforme, lieux)         | Partiel (personnes, organisations)                                                     | 02      |
| C1   | vCard : aller-retour sans perte des attributs inconnus ; rien de privé dans les notes synchronisées         | Existe (à préserver)                                                                   | —       |
| C1   | Relations orientées, réciproques, plusieurs contextes et périodes par paire                                 | Absent (une relation non orientée par paire)                                           | 02      |
| C1   | Participation et rencontre distinctes d'une invitation                                                      | Absent                                                                                 | 02 / 06 |
| C2   | Direction artistique CONTACT 1–7, jetons citron / pêche / rose, mode sombre                                 | Absent                                                                                 | 03      |
| C3   | Annuaire en grille et en liste, favoris, personnaliser les cartes, filtres, tri, recherche tolérante        | Partiel (liste et recherche)                                                           | 04      |
| C3   | « Poser la question » (recherche élaborée sans action)                                                      | Absent                                                                                 | 08      |
| C3   | Listes manuelles et dynamiques, clic droit, sélection multiple, export CSV / XLSX / vCard / PDF             | Absent                                                                                 | 04      |
| C4   | Fiche : Basique · Relationnelle · Géographique ; onglets de la vue Basique ; aperçu en deux colonnes        | Partiel (fiche unique)                                                                 | 04      |
| C4   | 29 champs complémentaires, 13 profils, IBAN masqué et protégé                                               | Absent                                                                                 | 02 / 04 |
| C5   | Bande des conversations (directes puis groupes), téléphone fixe, « Derniers mails »                         | Absent                                                                                 | 05      |
| C6   | Activité : dix faits, dernière rencontre confirmée, « Je l'ai croisé », lecture automatique de la rencontre | Partiel (échanges)                                                                     | 06      |
| C7   | Organisations suivies (reliées à un projet), affiliations datées, liens typés, finances publiques vérifiées | Partiel (organisations par nom)                                                        | 04 / 10 |
| C8   | File « À compléter », mises à jour sourcées et réversibles, rien vers iCloud sans validation                | Absent                                                                                 | 08      |
| C8   | Participants d'un événement : réponse, présence effective, rencontre                                        | Absent                                                                                 | 06      |
| C9   | Miniatures d'adresses, vue Géographique, carte générale, contacts d'une destination de Voyages              | Absent                                                                                 | 09      |
| C10  | Mon réseau et vue Relationnelle, cinq couronnes, « Pourquoi ici ? »                                         | Absent                                                                                 | 09      |
| C11  | Qui connaît qui, arbre généalogique, compétences, Évolution                                                 | Absent                                                                                 | 09      |
| C12  | Relations à entretenir, cadeaux, historique des changements, préparer un rendez-vous, Qualité du carnet     | Partiel (relances, anniversaires, idées cadeaux, préparation de rendez-vous, doublons) | 10      |

## Mails (M)

| Réf. | Exigence                                                                                                            | État de départ                                     | Étape   |
| ---- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------- |
| M2   | Matrice des capacités par connecteur et compte                                                                      | Fait (code) ; comptes réels à vérifier             | 01      |
| M3   | Références visuelles traduites                                                                                      | Fait ([audit](AUDIT-01.md#7-références-visuelles)) | 01      |
| M4   | Géométrie, thème verre, fond, transparence, thèmes, rail 72 px, poignées, tag projet                                | Absent                                             | 03      |
| M5   | Second menu : Important, Boîte de réception, Projets, Catégories, dossiers ; étoile manuelle                        | Partiel (8 vues)                                   | 04 / 05 |
| M5   | 22 catégories (dont Factures, Billets, Commandes, Newsletters déjà là), règles fil / adresse / domaine              | Partiel                                            | 02 / 05 |
| M5   | Propositions Tâche, Événement, Finances, Voyage depuis un mail, après validation                                    | Partiel (tâche liée, facture payée, colis)         | 10      |
| M6   | Liste à droite, ligne par conversation, Extrait / Résumé IA, actions au survol, sélection multiple, clic droit      | Partiel (liste simple)                             | 05      |
| M6   | Mise en attente personnelle des mails (pas des messages)                                                            | Absent                                             | 05      |
| M7   | Lecture synchronisée Gmail / Outlook à l'ouverture visible ; annulation 20 s ; file durable                         | Absent (`mark_read` jamais mis en file)            | 05      |
| M8   | Fiche flottante 336 px, résolution d'identité sans le nom seul, fiche complète, liens vers le fil exact             | Partiel (contact de l'expéditeur)                  | 04 / 05 |
| M8   | Types de relation par famille, statistiques de relation fermées par défaut                                          | Absent                                             | 02 / 04 |
| M9   | Mouvements communs, réduction de mouvement, gestes iPhone                                                           | Absent                                             | 03      |
| M10  | Assistant de rédaction commun (FR, EN, NL), soulignements, reformulations, style personnel                          | Absent                                             | 07      |
| M11  | Fenêtres de composition flottantes, nouveau mail, contrôle avant envoi                                              | Absent (réponse texte seulement)                   | 07      |
| M11  | Bouton cliquable de bout en bout, 17 capacités, signatures contextuelles, versions                                  | Absent                                             | 07      |
| M12  | En attente de réponse, réponse sur une autre plateforme, Transformer en…, recherche en langage naturel, Aujourd'hui | Partiel (suivi de réponse, tâche liée)             | 08 / 10 |
| M13  | Livraison par lots et recette complète                                                                              | —                                                  | 10      |

## Avancement

L'état de départ ci-dessus ne bouge pas ; ce tableau dit ce que chaque étape a livré, avec sa preuve.

### Étape 02 — fusionnée (#172 fils de Messages, #173 identités et liens, #174 correctif)

| Réf.        | Livré                                                                                                      | Preuve                                                   | Reste                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------ |
| MSG2        | Comptes, fils et messages durables, contrat de relève v2, textes longs, ordre stable, ancien partage relié | `messages-threads.integration.ts` (14), `test_releve.py` | Mesure réelle sur le Mac après déploiement |
| MSG3        | Groupes et canaux relevés, inventaire, exclusion, mode privé, effacement de la copie                       | `messages-threads.integration.ts`, `messages.spec.ts`    | —                                          |
| C1, C7, C8  | Mentions, liens orientés, identités par plateforme, affiliations datées, organisations suivies             | `contacts-identites.integration.ts` (13)                 | Écrans : étape 04                          |
| M5, M8      | 22 catégories partagées, 49 types de relation par famille                                                  | `contacts-identites.integration.ts`                      | Écrans : étapes 04 et 05                   |
| C8 (agenda) | Participants : invitation, présence, rencontre distinctes                                                  | `contacts-identites.integration.ts`                      | Écrans : étape 06                          |

### Étape 03 — fusionnée (#175) (thème et composants communs)

| Réf. | Livré                                                                                                                                                                                                                 | Preuve                                                                                | Reste                                                                            |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| M4   | Fond Aurore / Brume / Uni / image privée, cadre givré 24 px, verre des surfaces (86 / 90 / 98 %), transparence 0–40 %, Système / Clair / Sombre sans éclair, rail 72 ↔ 216 px mémorisé, poignée, tag de projet teinté | `appearance.integration.ts` (8), `appearance.test.ts` (6), `v7-apparence.spec.ts` (9) | Trois colonnes des Mails (dossiers, liste, lecture) et leurs poignées : étape 05 |
| M9   | Jetons de mouvement (120 / 150 / 130 / 230 / 180 / 160 ms, une courbe), réduction du mouvement, pas de transition universelle                                                                                         | `globals.css`, DESIGN.md                                                              | Gestes iPhone : étape 09 ; usage des entrées par écran : étapes 04–07            |
| C2   | Citron #EDFA83 (encre anthracite), pêche #FFF1E3, rose #FCE6EA, mode sombre, avatar et étiquettes                                                                                                                     | axe en sombre sur Mails, Contacts, Messages                                           | Fiches CONTACT 1–7 : étape 04                                                    |
| MSG4 | Rail 72 px, thème sombre, poignée de la liste des conversations (292–520 px, clavier, double-clic, par format), replis à 390 px                                                                                       | `v7-apparence.spec.ts`, captures à 1 440, 1 280, 1 024, 768, 390 px                   | Grille 224 / 352 / 792, bulles bleues et grises : étape 05 (MSG7)                |

### Étape 04 — en revue, #176 (annuaire, fiche, organisations, fiche flottante)

| Réf. | Livré                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Preuve                                                                                              | Reste                                                                                                 |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| C3   | Grille par défaut et liste, recherche tolérante, filtres combinables et actifs, tris stables, pagination, favoris, cartes personnalisables, menu d'actions (clic droit, Maj+F10, appui long), sélection multiple et mail collectif en Cci, listes manuelles et dynamiques, exports CSV / XLSX / vCard / PDF avec aperçu                                                                                                                                                                                                     | `contacts-annuaire.integration.ts` (15), `contacts-annuaire.test.ts` (7), `v7-annuaire.spec.ts` (9) | « Poser la question » (08) ; filtres langue, lieu, cercles, période ; transition animée vers la fiche |
| C4   | Trois vues, neuf onglets, Aperçu en deux colonnes, voisins de 248 px, actions Appeler · Mail · Message · Rendez-vous · Modifier · Plus                                                                                                                                                                                                                                                                                                                                                                                      | `v7-annuaire.spec.ts`                                                                               | 29 champs complémentaires, IBAN protégé, adresses (C9)                                                |
| C7   | Organisations suivies par projet, fiche à sept onglets, liens projet et entre organisations, finances publiques jamais sans vérification                                                                                                                                                                                                                                                                                                                                                                                    | `v7-annuaire.spec.ts`, `contacts-identites.integration.ts`                                          | Vérification des registres publics, actualités, graphe (09–10)                                        |
| M8   | Fiche flottante de 336 px au bord droit, ouverte sur l'expéditeur et les destinataires d'un mail et sur la personne d'une conversation : portrait, poste, projet et relation, quatre actions, coordonnées, plateformes, dernier échange, prochain rendez-vous, trois échanges, tâches, fichiers, « Voir la fiche complète » ; Échap, croix ou clic à côté (qui ne déclenche rien d'autre), focus rendu ; trouvée par identifiant, adresse, numéro ou identité, jamais par le nom seul ; homonymes : choix ; inconnu : créer | `contacts-fiche-flottante.integration.ts` (5), `v7-fiche-flottante.spec.ts` (4)                     | « Rattacher à un contact existant » depuis la fiche (07) ; ouverture au survol                        |
| C5   | Bande des conversations de la fiche (directs puis groupes, cases de 84 px), « Derniers mails » dédoublonnés, « Appels avec … » (le journal d'appels n'est pas relevé, il le dit ; appeler, copier, consigner)                                                                                                                                                                                                                                                                                                               | `contacts-fiche-flottante.integration.ts`, `v7-fiche-flottante.spec.ts`                             | Fil ouvert à la bonne conversation (05, l'écran du fil n'a pas encore d'adresse)                      |
| MSG5 | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | —                                                                                                   | Menu, classement et liste de Messages : non commencé, à reprendre en tête de l'étape 05               |

## Cas de référence (fictifs) à rejouer

Repris du cahier des charges, à construire avec l'étape qui en a besoin, sur des données fictives (`example.test`) :

1. Échange de 30 messages dont 12 du propriétaire ; message de plus de 4 000 caractères ; deux homonymes ; changement
   de nom ; deux comptes ; ancien partage manuel ambigu (étape 02).
2. Compte avec trois groupes, un quatrième découvert, un exclu puis renommé ; 500 messages paginés ; pause et reprise
   du relais ; canal Slack avec racine, réponses et mentions (étape 02).
3. Groupe de six messages : 10 h proposé, corrigé à 11 h, confirmation demandée avant vendredi (étape 05).
4. Trois fils d'une même personne sur trois applications, trois brouillons (étapes 05 et 07).
5. Zéro projet, projet renommé, deux homonymes, projet archivé ; 22 catégories (étape 04).
6. Fil de quatre non-lus dont deux hors écran ; annulation à 19 secondes ; reprise après rechargement (étape 05).
7. Bouton « Confirmer ma présence » inséré par /bouton, déplacé, dupliqué, rouvert ; deux connecteurs simulés (étape 07).
8. Contacts : deux directs anciens, huit groupes récents, sept fils mail ; événement accepté puis manqué ; deux
   mentions de même prénom ; parenté orientée (étapes 05, 06, 09).
