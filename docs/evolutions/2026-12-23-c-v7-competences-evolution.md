# 2026-12-23 — C — Communication V7, étape 09D : compétences et Évolution (C11)

Fin de C11 du chantier [Communication V7](../communication/README.md), à la suite de 09C
([note B](2026-12-23-b-v7-qui-connait-qui-arbre.md)), sur la même branche.

## Ce qui change pour Alex

- **Compétences sur une fiche** (onglet Organisations) : le terme tel qu'il est écrit, un domaine, d'où tu le sais.
  « Renseignée » ou « confirmée le … ». Rien ne part vers iCloud.
- **Contacts › Compétences** : chercher par compétence, domaine, langue, ville, projet ou organisation. « Fundraising »
  trouve « levée de fonds », sans changer le terme de la fiche. Chaque résultat dit pourquoi il est là, le dernier
  échange connu, et « disponibilité inconnue ». Une fonction qui contient le mot n'est qu'un indice, montré après. Ordre
  alphabétique, jamais un classement.
- **« Qui peut m'aider en fundraising ? »** fonctionne dans la recherche. L'apostrophe de l'iPhone (’) est comprise
  dans toutes les questions.
- **« Qui peut me présenter à … ? »** tient maintenant compte des liens déclarés depuis 09C.
- **Évolution** (bouton sur la carte de Mon réseau) : le réseau à une date passée. En haut, la date, les filtres et la
  légende ; en bas, Lecture / Pause, période précédente et suivante, mois ou année, curseur, Retour à aujourd'hui,
  Quitter. Rien ne bouge avant que tu lances la lecture. Chacun garde sa direction ; seule sa distance suit les faits de
  l'époque. Un lien terminé s'estompe.
- **Chronologie en liste** sous le dessin, avec « Voir » pour aller à la date d'un fait.
- **Honnête sur les dates** : « Première rencontre attestée » et « Première trace disponible » sont deux faits. Ce qui
  n'a pas de date est à part, sur demande.
- En quittant, Mon réseau retrouve son zoom, ses filtres et ses couleurs.

## Technique

- Migration additive `202612230901_contacts_competences.sql` : `crm_skills` (suit une fusion de fiches et son annulation).
- Évolution lit rencontres confirmées, présences sur place, jours d'échange, rôles, liens et affiliations datés. Elle ne
  lit jamais `created_at`, `observed_at`, les étiquettes, « importante » ni la couronne choisie : ce sont des données
  d'aujourd'hui. La proximité de chaque mois suit la règle de Mon réseau, sur les seuls faits de l'époque.
- Actions `crm.skill.add`, `crm.skill.decide`, `crm.skill.remove` (les deux dernières interdites à une IA) ; routes
  `/api/contacts/competences` et `/:id` ; événement `crm.identity_changed` (`skill`).
- Tests : `crm-competences-evolution.test.ts` (9), `contacts-competences.integration.ts` (6), un cas de plus dans
  `recherche-universelle`, `v7-evolution.spec.ts` (3).

## Limites

- Les variantes d'une compétence viennent d'une liste fixe de quatorze groupes, à compléter dans le code.
- Le dessin montre 150 personnes au plus ; les autres sont comptées et restent dans la chronologie.
- Sur téléphone, les boutons de lecture sont abrégés (‹, ›, Auj., ✕) ; leur nom complet reste lu.
- Peu de dates sont connues au départ : Évolution s'enrichit avec les « Depuis » que tu renseignes.

## Ce qui reste (étape 09)

- 09E : alertes, gestes et état des plateformes ([note D](2026-12-23-d-v7-messages-alertes-gestes.md)).
