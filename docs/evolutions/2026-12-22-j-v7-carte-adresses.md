# 2026-12-22 — J — Communication V7, étape 09A : adresses, vue Géographique et carte des contacts (C9)

Première partie de l'étape 09 du chantier [Communication V7](../communication/README.md). Les suivantes traiteront
Mon réseau et la vue Relationnelle (C10), puis Qui connaît qui, l'arbre, les compétences et l'Évolution (C11).

## Ce qui change pour Alex

- **Adresses postales dans la fiche** : domicile, travail ou autre (rue, code postal, ville, région, pays), dans
  « Modifier la fiche ». Elles viennent des contacts iCloud (ligne ADR de la vCard) et y repartent quand Alex les
  modifie, comme les mails et les numéros. Les fiches iCloud déjà relevées reçoivent leurs adresses au prochain
  relevé, depuis la vCard gardée par SYLAS : rien n'est envoyé à iCloud pour cela.
- **Coordonnées** : une ligne par adresse, avec « Ouvrir dans Google Maps ». Le lien ne porte que le texte de
  l'adresse, jamais le nom, les étiquettes ou les notes, et s'ouvre dans le navigateur (Safari n'est pas forcé).
- **Vue Géographique** de la fiche : une rangée par adresse personnelle ou professionnelle, texte à gauche,
  miniature de 112 × 76 px à droite, « Ouvrir dans Google Maps », « Copier l'adresse », deux filtres (personnelles,
  professionnelles). Quand la ville est déjà connue de SYLAS et que la carte hors ligne est posée, la carte montre un
  pin plein pour le domicile et un pin creux pour le travail ; cliquer un pin met la rangée en évidence, et
  « Voir sur la carte » fait l'inverse. Sans adresse, une invitation à en ajouter une.
- **Carte des contacts** (Contacts › Carte) : les personnes par pays puis par ville, avec le nombre de personnes
  distinctes (deux adresses dans la même ville comptent une fois), un filtre personnel / professionnel, les
  adresses sans ville ni pays dans une liste à part, et la carte pour les villes déjà connues.
- **Voyages** : sur la page d'un voyage, « Contacts sur place » liste les contacts dont une adresse actuelle est
  dans une ville du voyage, puis dans le même pays, avec la raison, « Préparer un message » et « Proposer un
  rendez-vous ». Rien n'est supposé de leur présence aux dates du séjour, rien n'est partagé avec les autres
  voyageurs.
- **Annuaire** : la colonne et le champ de carte « Ville » se remplissent (domicile d'abord, sinon travail).

## Ce qui ne se fait pas, exprès

- **Aucun géocodage** : SYLAS n'envoie aucune adresse à un service de cartes. Une ville n'a un point sur la carte
  que si SYLAS la connaît déjà avec des coordonnées (un lieu de Voyages de type ville), et à la précision de la ville.
  Activer un géocodeur (coût, conditions, envoi du carnet) est une décision d'Alex, non prise ici.
- Aucune rencontre, position d'un proche, localisation en direct, adresse du siège d'un employeur ni historique
  des domiciles ; aucun quartier inventé à partir d'un code postal ; un domicile n'est jamais placé à l'adresse
  d'une entreprise.

## Technique

- Migration `202612222135_contacts_adresses.sql` : `crm_people.addresses` (20 au plus) et `addresses_read`
  (rattrapage des vCards gardées, une fois, au relevé suivant).
- `vcard.ts` lit et écrit ADR (TYPE=HOME / WORK, libellé Apple, code pays X-ABADR) ; une adresse inchangée garde
  ses lignes d'origine. `src/domains/crm/geography.ts` (type d'adresse, texte, lien, villes connues, carte
  générale, contacts d'une destination). `WorldMap` accepte un libellé et une sélection reliée à la liste.
- Pages : `/contacts/carte` ; vue Géographique de `/contacts/[id]` ; panneau « Contacts sur place » de
  `/voyages/[id]`.
- Tests : `crm-geographie.test.ts` (5), `contacts-geographie.integration.ts` (4), `v7-carte.spec.ts` (3).

## Limites

- Pas de regroupement par zoom sur la carte : le regroupement par pays et par ville est dans la liste, et la carte
  montre un pin par ville connue.
- Pas de quartier (la vCard n'en a pas).
- La fusion de deux fiches garde les adresses de la fiche gardée.
- Sans carte hors ligne posée sur la machine, seules la liste et les liens s'affichent.

## Ce qui reste (étape 09)

- 09B : Mon réseau et vue Relationnelle (C10).
- 09C : Qui connaît qui, arbre généalogique, compétences, Évolution (C11).
- Notifications, gestes et diagnostic de Messages (MSG, étapes 09–10).
