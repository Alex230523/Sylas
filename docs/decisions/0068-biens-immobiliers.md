# 0068 — Finances : les biens immobiliers

- **Date** : 2026-12-27
- **Statut** : Acceptée (demande d'Alex du 27 décembre 2026 : « une partie dans Finances par rapport aux biens immobiliers »)
- **Lot** : hors lot

## Contexte

Alex prépare un achat ou une location : il n'a aujourd'hui ni bien ni bail à saisir. Il veut suivre un logement de bout en bout dans Finances : le contrat, le contact qui loue, les charges par an, ce que le bien rapporte, une case « j'utilise ce logement », et des liens avec le reste de SYLAS. Ses réponses : les quatre parties demandées (fiche et bail, charges et rendement, problèmes et travaux, prêt et fiscalité) ; montants venus d'Actual et d'une saisie à la main ; biens à Bruxelles, en Wallonie ou à l'étranger.

## Décision

- **Un bien est un élément** (`items.kind = 'property'`, table `properties`). Il se trouve par la recherche et se relie à tout par les liens universels ([ADR 0004](0004-elements-et-liens.md)) : contact, document, tâche, événement, transaction, objet. Rien n'est recopié.
- **Trois états** : « à l'étude » (rien n'est signé), « en cours », « ancien ». **Un nouveau bien est à l'étude** : un projet n'entre dans aucun total, ses chiffres sont une simulation.
- **Deux rôles** : propriétaire ou locataire. Le même écran sert au bien qu'Alex loue à quelqu'un et à celui qu'il loue pour lui.
- **« J'utilise ce logement »** est une case de la fiche. Un logement utilisé ne se juge pas à son rendement : l'écran montre ce qu'il coûte, ne dit pas qu'il est vide, et renvoie vers Maison et Inventaire.
- **Un bail** (`property_leases`) nomme l'autre partie : une fiche des Contacts (personne ou organisation) ou, à défaut, un simple nom. Avec une fiche, SYLAS tient le lien « Concerne » entre le bien et le contact : la fiche du contact montre le bien ; le lien part quand plus aucun bail du bien ne nomme ce contact.
- **Un terme dépassé ne termine pas un bail** : beaucoup se prolongent seuls. Seule la date de départ notée par Alex le clôt ; l'écran pose la question.
- **Les charges** (`property_charges`) sont récurrentes : un montant par mois, par trimestre ou par an, ramené à l'année. Une charge « refacturée au locataire » ne pèse pas sur ce que le bien rapporte.
- **Ce que le bien rapporte se calcule à la lecture** (`property-format.ts`), jamais stocké : loyers des baux en cours sur douze mois, moins les charges actives à la charge d'Alex ; rendement brut et net sur le prix d'achat plus les frais. Sans prix, pas de rendement. Sans bail, le « loyer attendu » sert à simuler, et il est dit estimé ; il ne compte jamais comme un loyer reçu dans le total.
- **C'est une photo au rythme d'aujourd'hui**, avant impôt et avant prêt. Ce qui a vraiment été encaissé se lit dans les transactions.
- **Aucune règle de droit dans cette étape** : ni indexation, ni délai d'enregistrement, ni plafond de garantie. Elles diffèrent selon la région et viendront avec leurs sources.
- **Confidentialité** : les événements et l'audit disent ce qui a changé (bien, bail, charge) et le type de bien, jamais une adresse, un nom ni un montant. Aucun accès pour les proches. Une IA prépare une fiche, un bail ou une charge **sur validation** ; elle ne retire jamais un bien ([ADR 0050](0050-matrice-d-autonomie.md)).

## Conséquences

- Les montants sont en clair, comme le reste de Finances (transactions, soldes).
- Retirer un bien archive l'élément ; ses baux et ses charges sortent des écrans avec lui.
- Un lien « Concerne » posé à la main entre un bien et un contact part aussi quand le dernier bail qui nomme ce contact est retiré.
- Le patrimoine net de la page Finances ne compte pas encore les biens : il attend le prêt (valeur moins capital restant dû).

## Suites prévues (même demande)

1. Problèmes et travaux : sinistre, réparation, entretien, avec tâche, coût et document.
2. Montants réels : transactions d'Actual rattachées au bien, et mouvements saisis à la main.
3. Prêt, fiscalité, certificats, indexation du loyer, par région, avec les textes officiels.

## Alternatives écartées

- **Tout mettre dans Homestead ou Maison** : ces modules décrivent le lieu où Alex vit ; un bien loué à quelqu'un est d'abord de l'argent et des contrats.
- **Stocker le rendement** : un chiffre qui devient faux au premier changement de loyer.
- **Calculer le loyer depuis les transactions dès maintenant** : Alex n'a pas encore de bien ; la saisie à la main permet de simuler un projet tout de suite.
