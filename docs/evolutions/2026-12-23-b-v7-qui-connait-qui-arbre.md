# 2026-12-23 — B — Communication V7, étape 09C : Qui connaît qui et arbre généalogique (C11)

Troisième partie de l'étape 09 du chantier [Communication V7](../communication/README.md), à la suite de
09A et 09B (#182). C11 est coupé en deux : cette note couvre les chemins, l'arbre et l'édition des liens ; les compétences et
l'Évolution forment 09D.

## Ce qui change pour Alex

- **Qui connaît qui** (Contacts › Qui connaît qui) : choisir deux personnes, ou une personne et une organisation.
  Jusqu'à cinq chemins distincts, les connaissances d'abord et le plus court en premier. Chaque étape dit le sens, la
  période et l'origine du lien. Une organisation commune est un chemin à part : l'écran rappelle que ça ne dit pas que
  les gens se connaissent. Survoler ou viser au clavier un trajet le souligne et atténue les autres. Sinon : « Aucun
  chemin connu ».
- **Demande de présentation** : au clic seulement, un texte à relire, copier et envoyer soi-même. Rien n'est envoyé ni
  enregistré.
- **Arbre généalogique** depuis chaque fiche, et depuis un proche sans fiche : générations, plusieurs parents, unions
  actuelles et passées, familles recomposées. Toucher quelqu'un centre l'arbre sur lui. Liste équivalente sous l'arbre.
- **Déclarer un lien** depuis une fiche ou l'arbre : parent, partenaire, ami, collègue… avec ses dates si elles sont
  connues. L'autre peut n'être qu'un nom. Un lien se termine (il reste dans l'historique) ou se retire ; une suggestion
  se valide ou s'écarte. Aucun écran ne le permettait jusqu'ici.
- **Corrigé** : dans « Relations », une ancienne relation simple apparaissait deux fois et comptait double.

## Technique

- Aucune migration. `known-links.ts` devient la lecture commune des liens validés (reprise de `network.ts`).
- Alex n'est jamais un intermédiaire ; il est relié à quelqu'un par un rôle déclaré ou une rencontre confirmée, jamais
  par un simple mail. Six étapes au plus, recherche bornée.
- La boucle de filiation est refusée à travers les mentions aussi, à la déclaration, à la validation d'une suggestion
  et au rattachement d'une mention.
- Actions `crm.relation.declare` (interdite à une IA) et `crm.link.end` ; routes `/api/contacts/liens`,
  `/api/contacts/liens/:id`, `/api/contacts/reseau/noeuds`.
- Tests : `crm-chemins-arbre.test.ts` (10), `contacts-chemins.integration.ts` (8), `v7-chemins.spec.ts` (3).

## Limites

- L'arbre s'arrête à 80 personnes et 4 générations, et le dit. Les parents d'un conjoint se voient en centrant l'arbre
  sur lui.
- Une fusion de deux fiches ne vérifie pas encore qu'elle ne crée pas de boucle ; l'arbre s'affiche quand même.
- Une mention créée par erreur reste proposée dans la recherche après le retrait de son lien.

## Ce qui reste (étape 09)

- 09D : compétences et Évolution ([note C](2026-12-23-c-v7-competences-evolution.md)).
- Notifications, gestes et diagnostic de Messages.
