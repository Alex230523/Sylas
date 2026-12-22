# 2026-12-22 — I — Communication V7, étape 08B : file « À compléter », qualité du carnet, langues parlées (C8, C12)

Seconde partie de l'étape 08 du chantier [Communication V7](../communication/README.md), après la recherche universelle
(08A, [note H](2026-12-22-h-v7-recherche-universelle.md)). Même branche et même pull request.

## Ce qui change pour Alex

- **Une page « À compléter »** (`/contacts/a-completer`, lien depuis Contacts) : une question courte par fiche, les
  plus récentes d'abord. Chaque question montre le fait qui la motive, sa source (le mail, l'agenda, l'affiliation)
  avec sa date, la valeur actuelle et la valeur proposée. Réponses : **Confirmer**, **Corriger**, **Je ne sais pas**,
  **Plus tard** (une semaine) et **Ne plus demander** (pour cette fiche et ce genre de question).
- **Questions du contexte récent (C8)** : « Cette signature indique une nouvelle fonction. Est-elle toujours
  actuelle ? » (signature d'un mail que la personne a écrit, 60 derniers jours) ; « Tu avais invité cette personne.
  L'as-tu croisée sur place ? » (rendez-vous des 14 derniers jours, pas un grand événement). Oui note la rencontre ;
  Non la refuse.
- **Qualité du carnet (C12)**, en filtres : Doublons (renvoi vers la comparaison champ par champ), Numéros
  incomplets, Adresses mail invalides ou à vérifier (faute de frappe probable proposée), Noms manquants (nom de
  l'expéditeur proposé), Employeurs contradictoires (fiche contre affiliation en cours), Informations anciennes
  (fiche non revue depuis deux ans), Identités à rapprocher (profils proposés), Aucune interaction connue et
  Mentions à rattacher.
- **La même file partout** : trois questions au plus sur la fiche concernée (onglet Aperçu), trois questions du jour
  dans Aujourd'hui (« Questions sur tes contacts »). Une réponse donnée sur un écran vaut pour les autres ; une
  question traitée ne revient qu'avec un élément nouveau (une autre valeur, un autre rendez-vous).
- **Mises à jour sourcées et réversibles** : ce que la file écrit dans une fiche est gardé dans « Compléments et
  corrections » (onglets Activité et Détails) : ancienne valeur, nouvelle valeur, d'où elle vient, quand, et un bouton
  Annuler. Après une réponse, la file propose aussi Annuler tout de suite. L'annulation est refusée si la fiche a
  changé depuis : une correction plus récente d'Alex l'emporte.
- **Complément automatique, prudent** : une nouvelle automatisation « Complément des fiches » (toutes les heures)
  remplit la fonction ou l'organisation **vides** d'une fiche **propre à SYLAS** depuis une signature attribuable
  (nom complet de la personne, texte cité écarté). Jamais une fiche iCloud, jamais un champ déjà rempli, jamais un
  champ qu'Alex a corrigé ou dont il a annulé un complément.
- **Langues parlées** dans la fiche (Modifier la fiche › « Langues parlées », affichées dans Coordonnées). Elles
  restent dans SYLAS et ne partent pas vers iCloud. « Qui parle néerlandais parmi les contacts de Tigerstorm ? »
  répond désormais avec les fiches renseignées (la note dit combien de fiches indiquent leurs langues).

## Ce qui ne se fait pas, exprès

- Aucun message n'est envoyé au contact.
- Aucune fiche n'est proposée ni créée parce qu'une adresse écrit souvent.
- Personne n'est archivé pour inactivité : « Aucune interaction connue » est une question, rien d'autre.
- Vers iCloud, rien ne part sans réponse d'Alex : seule sa confirmation ou sa correction écrit une fiche iCloud (par
  la même porte que l'écran de la fiche, donc la boîte d'envoi CardDAV). Le complément automatique ne touche pas la
  file CardDAV.
- Une signature différente sans date de changement n'écrase rien : c'est une question.
- Une adresse corrigée remplace seulement l'adresse montrée ; une autre adresse de la fiche n'est jamais retirée.
- Aucune inférence de parenté, de compte bancaire ou de domicile.

## Technique

- Migration `202612221938_contacts_a_completer.sql` : `crm_people.languages`, `crm_queue_decisions` (réponses par
  empreinte de question), `crm_field_changes` (historique annulable).
- `src/domains/crm/completion.ts` (file calculée, réponses, écriture historisée, annulation, complément automatique)
  et `signature.ts` (lecture pure des signatures). Actions `crm.queue.decide` et `crm.change.undo` (validation pour
  une IA). Routes `GET/POST /api/contacts/a-completer`, `POST /api/contacts/a-completer/annuler`. Événements
  `crm.queue_decided` et `crm.field_change_undone` (le genre de question et la réponse, jamais la valeur).
- La question est recalculée côté serveur à chaque réponse : la valeur proposée n'est jamais reprise du navigateur.
- Modules coupés : sans Mails, aucune signature ni nom d'expéditeur n'est lu ; sans Agenda, pas de question de
  rencontre.
- Tests : `crm-completion.test.ts` (7), `contacts-a-completer.integration.ts` (9), un test de plus dans
  `recherche-universelle.integration.ts` (langues), `v7-a-completer.spec.ts` (2).

## Limites

- La lecture des signatures est faite de règles : une signature en image ou très libre n'est pas lue.
- Pas de mise à jour automatique d'un champ déjà rempli, même avec une annonce datée (« depuis le 1er janvier… ») :
  c'est toujours une question.
- La fusion de deux fiches ne reprend pas les langues de la fiche fusionnée.
- Le bloc « À compléter » d'une fiche disparaît quand il n'a plus de question : l'Annuler immédiat n'y reste pas,
  l'historique de la fiche le garde.

## Ce qui reste

- Étape 09 : carte et réseau (C9 à C11), dont « Qui connaît qui ».
- Étape 10 : suivis (12.1), transformations, Aujourd'hui, recette.
