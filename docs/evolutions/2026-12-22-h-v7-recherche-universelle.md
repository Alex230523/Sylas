# 2026-12-22 — H — Communication V7, étape 08A : recherche universelle et « Poser la question » (12.3, C3)

Première partie de l'étape 08 du chantier [Communication V7](../communication/README.md). La seconde (08B) traitera
la file « À compléter » des fiches (C8, C12).

## Ce qui change pour Alex

- **Une page « Rechercher »** (`/recherche`, aussi dans la palette ⌘K) : un champ « Rechercher ou poser une
  question » qui cherche dans les Mails, les Messages, les Contacts et les Documents.
- **La question devient des filtres visibles** : « Dans : Mails, Documents », « Factures », « Période : ce
  trimestre », « Montant au-dessus de 500 € », « Sans réponse de ma part », « Projet : Tigerstorm », « Le plus
  récent », « Mots : … ». Chacun se retire d'un clic ; les sources se cochent et la période se choisit. La recherche
  exécutée est exactement celle qui est affichée.
- **La réponse** : une phrase courte, puis les résultats par source, avec la date, un extrait et le lien vers
  l'élément exact (le mail, la conversation, la fiche, le document). Ce qui ne peut pas être vérifié est dit :
  « Impossible de vérifier » (par exemple les langues, pas encore renseignées dans le carnet), « Vérification
  partielle » (messages au-delà des 3 000 plus récents, comptes dont les mails envoyés ne sont pas relevés), « À
  vérifier (non comptés) » (une facture sans montant lisible). Une absence de données n'est jamais présentée comme
  une absence.
- **Les cas du cahier** : le dernier mail sur un sujet, avec l'extrait ; les factures d'une période au-dessus d'un
  montant, montant lu dans le mail ; les réunions proposées sans réponse de ma part, rapprochées avec mes mails
  envoyés du même fil et avec le dernier message de chaque conversation ; les demandes (sponsoring…) restées sans
  réponse reçue, avec « une réponse par un autre canal reste possible ».
- **Dans l'annuaire**, le champ devient « Rechercher ou poser une question » : des mots filtrent comme avant ; une
  question (« Qui ai-je croisé à Bruxelles le mois dernier ? ») part, par Entrée ou « Poser la question », vers la
  recherche, qui répond avec les fiches et la preuve (date et lieu de la rencontre). Aussi : organismes liés à deux
  projets (liens vérifiés), qui peut me présenter à une personne (lien connu, capacité de présenter inconnue).
- **Dans la palette ⌘K**, toute saisie propose en dernier « Poser la question : « … » ».
- Rien n'est modifié ni envoyé par une question, et aucune IA n'est appelée.

## Technique

- `src/domains/search/interpret.ts` (pur) et `universal.ts` (moteur) ; route `GET /api/recherche` (plan interprété
  ou plan modifié relu comme une donnée, 60 recherches par minute) ; page `/recherche` (première réponse calculée sur
  le serveur) ; `components/search/universal-search.tsx` ; `components/crm/directory-search.tsx` ; option de la
  palette.
- Aucune migration, aucune écriture, aucun événement : une question ne laisse pas de trace dans le journal.
- Tests : `search-interpret.test.ts` (8), `recherche-universelle.integration.ts` (10), `v7-recherche.spec.ts` (3).

## Limites

- L'interprétation est faite de règles écrites, en français : une tournure imprévue devient des mots à chercher (le
  filtre « Mots » le montre, et se retire). Pas encore d'interprétation par l'IA.
- Les langues parlées ne sont pas dans le carnet : la question répond « impossible de vérifier » (à ajouter en 08B).
- Les montants des documents ne sont pas lus ; les montants des messages non plus.
- « Qui peut me présenter » s'arrête aux liens directs (relation renseignée, même organisation) ; les chemins à
  plusieurs étapes viendront avec « Qui connaît qui » (C11, étape 09).

## Ce qui reste (étape 08)

- 08B : file « À compléter » (questions sur les fiches, mises à jour sourcées et réversibles, rien vers iCloud sans
  validation), qualité du carnet, langues parlées.
