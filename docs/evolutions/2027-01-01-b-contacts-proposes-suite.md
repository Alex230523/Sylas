# Contacts : fiches proposées, lecture critique et une ligne par personne

- **Date** : 1er janvier 2027
- **Branche** : `claude/contacts-proposes-suite`, partie de `main` à `038c4de6`
- **Demande d'Alex** : « Ne change pas de fonctionnalité, seulement modif et ajout. » Un avis critique sur ce qui est un prénom, un nom de famille, une entreprise ; les majuscules en minuscules sauf un acronyme ; proposer d'abord de fusionner deux « Laura » venues de plusieurs conversations et adresses. Idées retenues : signature, tri, projet. Idée refusée : écarter tout un domaine. Maquette « À valider · Contacts proposés » validée (« okok continue »).

## Ce qui change

1. **Lecture critique du nom** (`src/domains/crm/proposal-names.ts`, pur) :
   - « GETTEMANS Laura » → Laura / Gettemans ; « JEAN-PIERRE D'HONDT » → Jean-Pierre / D'Hondt ; « VAN DER » au milieu d'un nom crié → « Van der ». Restent en capitales : un sigle d'organisation court (ING), une forme juridique (ASBL, SA, SRL…), des initiales (JF).
   - L'ordre prénom / nom se lit dans la virgule, dans les capitales, ou dans l'adresse `prenom.nom@`. Quand rien ne le dit (tout en capitales, plus de trois mots), la ligne le signale et propose « Inverser ».
   - Une société (forme juridique, mot comme « Facturation », « Équipe », « Service », chiffre, ou nom égal au domaine) est marquée « Entreprise ? » : ni prénom ni nom inventés, le nom va dans Organisation. « C'est une personne » rend la main.
   - « Camille Fictive (Engie) », « Camille from Notion » : l'employeur est séparé du nom.
2. **Une seule ligne par personne** : les adresses et conversations au même prénom et nom (accents, casse, ordre mis à part) sont réunies. « Créer » fait une seule fiche avec toutes les adresses, et y rattache les conversations. « Séparer » redonne une ligne par source (le temps de la page). « Relier » et « Écarter » portent sur toutes les sources de la ligne. Un prénom seul ne réunit personne.
3. **Organisation et fonction pré-remplies** : lues dans la signature des trois derniers mails de la personne (`signature.ts`, déjà utilisé pour compléter les fiches) ; sinon l'organisation vient du nom affiché ou du domaine de l'adresse, jamais d'une boîte personnelle (gmail, outlook, skynet…). L'origine est écrite sous le champ.
4. **Tri** : plus d'échanges (comme avant, par défaut), plus récents, par nom.
5. **Projet et rôle** : un projet, puis un rôle, choisis sur la ligne ; la fiche reçoit ce rôle à la création (`addPersonRole`).

Rien n'est retiré : cocher, corriger, créer, relier, écarter, iCloud restent.

## Ce qui change dans les échanges avec le serveur

- `crm.proposals.accept` : chaque entrée porte `keys` (une ou plusieurs sources) au lieu de `key`, et peut porter `organization`, `jobTitle`, `role { contextId, typeId }`.
- `crm.proposals.attach` : `keys` au lieu de `key`.
- Pas de migration, pas de nouvelle dépendance. Les actions restent soumises à validation pour un agent.

## Tests

- Unitaires : `tests/unit/contacts-proposes.test.ts` (12, dont 5 sur la lecture du nom).
- Intégration : `tests/integration/contacts-proposes.integration.ts` (20, dont 5 nouveaux : groupe, fiche unique avec rôle, entreprise, prénom seul, relier un groupe).
- Bout en bout : `tests/e2e/contacts-proposes.spec.ts` (un parcours de plus : groupe, entreprise, tri, séparer, créer avec fonction et projet ; axe).

## Limites connues

- Des règles, pas une IA : une société au nom de personne (« Martin Dupont SPRL » est reconnue, « Dupont & Fils » aussi, « Chez Léon » non) ou une personne au nom de société peuvent être mal classées. Tout se corrige sur la ligne.
- L'organisation tirée du domaine est une proposition : « prenom@universite.example » donne « Universite ».
- Deux personnes différentes qui portent exactement le même prénom et le même nom sont réunies : « Séparer » sert à cela.
- « Séparer » n'est pas retenu après un rechargement.
- Le téléphone d'une signature n'est pas repris.
