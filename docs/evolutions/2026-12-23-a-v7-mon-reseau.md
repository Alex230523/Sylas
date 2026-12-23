# 2026-12-23 — A — Communication V7, étape 09B : Mon réseau et vue Relationnelle (C10)

Deuxième partie de l'étape 09 du chantier [Communication V7](../communication/README.md), sur la même branche que
09A ([note J](2026-12-22-j-v7-carte-adresses.md)). La suivante (09C) traitera Qui connaît qui, l'arbre, les
compétences et l'Évolution (C11).

## Ce qui change pour Alex

- **Mon réseau** (Contacts › Réseau) : toi au centre (68 px), cinq couronnes de proximité — Cercle intime, Très
  proche, Relation régulière, Connaissance, Relation éloignée ou occasionnelle — et « À préciser » quand il manque
  des données. Les couronnes 1 à 4 sont dessinées ; la couronne extérieure et « À préciser » sont comptées et
  listées (lisible même avec un grand carnet).
- **Cercles** en zones translucides avec nom et nombre : couple, famille proche, famille élargie, amis proches,
  amis, connaissances, anciens camarades d'école, universités et études, scouts, relations professionnelles,
  associatives et sportives, et les projets réellement présents dans SYLAS. Ils viennent des rôles déclarés pour
  toi, de quelques étiquettes (« famille », « scouts », « école »…) et des projets reliés ; aucun projet n'est tiré
  d'un cercle. Une personne de plusieurs groupes n'existe qu'une fois, dans son groupe le plus personnel, avec des
  segments colorés autour de son portrait.
- **Proximité suggérée et explicable** : « Pourquoi ici ? » donne les signaux (type déclaré, échanges sur 90 jours,
  continuité sur 12 mois, réciprocité, rencontres confirmées, projets communs, première trace, dernier échange,
  « importante »), les sources manquantes (appels non notés, voyages communs, activités régulières) et l'effet d'un
  choix manuel. Couple, famille proche et amis proches ne sont jamais éloignés pour une période sans échanges ; une
  relation seulement professionnelle n'est jamais placée plus près que « Relation régulière » ; les invitations
  seules et les notes ne comptent pas ; une zone de stabilité évite qu'une personne oscille entre deux couronnes.
- **Ton choix l'emporte** : dans la fenêtre d'une personne, « Modifier la proximité » montre la couronne cible avant
  de confirmer, puis propose Annuler. Une couronne choisie est fixée même sans échanges ; « Suggestion de SYLAS »
  la rend au calcul. Rien d'autre ne change (ni lien, ni étiquette, ni autorisation).
- **Fenêtre ancrée au nœud** : identité, groupes, projets, dernière rencontre confirmée, « Pourquoi ici ? », Voir la
  fiche, Recentrer, Modifier le lien ; feuille en bas sur téléphone ; Échap ferme sans remettre la carte à zéro.
- **Liens** : survoler, viser au clavier ou toucher un trait met en lumière ses deux extrémités et affiche le sens,
  le libellé, le projet, la période et la provenance (« Camille est parent de Lou · Lou est enfant de Camille »).
  Seuls les liens validés apparaissent ; être dans un même groupe ne crée aucun lien.
- **Commandes** : zoom avant et arrière, Recentrer, Ajuster ; légende rétractable (couleur par Cercle, Projet ou
  Relation ; code de traits de l'importance) ; filtres par personne, projet, cercle et type de lien ; liste
  textuelle équivalente sous la carte.
- **Importance des groupes pour toi**, par dimension (personnelle et émotionnelle, professionnelle et stratégique,
  vie actuelle) : majeur (tirets longs épais), habituel (tirets courts), périphérique (points fins). Indépendante du
  volume d'échanges.
- **Vue Relationnelle d'une fiche** : la personne au centre, ses liens connus autour (mentions comprises, en contour
  ouvert), toi identifiable avec ce qu'elle est pour toi et sa couronne, « Revenir à moi ». « Montrer ses
  relations » développe le degré suivant sans déplacer ce qui est déjà là. Une mention se rattache à une fiche ou
  devient une fiche, liens compris.
- Une automatisation « Proximité du réseau » retient chaque nuit la suggestion du jour (zone de stabilité).

## Technique

- Migration `202612222259_reseau_proximite.sql` : `crm_network_people` (couronne choisie, dernière suggestion) et
  `crm_network_groups` (importance par dimension).
- `src/domains/crm/network-proximity.ts` (cercles, suggestion, pur), `network-layout.ts` (géométrie, pure),
  `network.ts` (lectures, choix d'Alex, suggestions de la nuit). Actions `crm.network.proximity` et
  `crm.network.importance` (validation pour une IA) ; routes `/api/contacts/reseau/proximite`, `/importance`,
  `/liens`, et `/api/contacts/mentions` (rattacher une mention, action existante `crm.mention.attach`). Événement
  `crm.network_changed` (le geste, jamais qui ni où).
- Pages : `/contacts/reseau` ; panneau « Carte des relations » de la vue Relationnelle d'une fiche.
- Tests : `crm-reseau.test.ts` (10), `contacts-reseau.integration.ts` (4), `v7-reseau.spec.ts` (2).

## Limites

- Mode « Organiser » (glisser une bulle sans changer sa couronne) et « geler la disposition » : pas encore ; le
  placement est déterministe, donc stable d'une visite à l'autre.
- Pas encore les questions concrètes (« Vous échangez souvent pour ce projet. Est-ce aussi une personne proche ? »).
- Pas de portraits : des initiales (les photos des contacts ne sont pas relevées).
- Groupes personnalisés : seulement par les étiquettes reconnues.
- Les appels, voyages communs et activités régulières ne sont pas relevés : la suggestion le dit.

## Ce qui reste (étape 09)

- 09C : Qui connaît qui et arbre généalogique ([note B](2026-12-23-b-v7-qui-connait-qui-arbre.md)) ; 09D : compétences et
  Évolution (C11).
- Notifications, gestes et diagnostic de Messages (MSG, étapes 09–10).
