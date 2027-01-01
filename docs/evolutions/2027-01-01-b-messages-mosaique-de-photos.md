# Messages : la mosaïque d'un groupe montre les photos des contacts

- **Date** : 1er janvier 2027
- **Branche** : `claude/messages-mosaique-photos`, partie de `main` à `038c4de6`
- **Demande d'Alex** : « les icônes des conversations = photo de contact, et pour les groupes mosaïque de photos des contacts ».

## Ce qui existait déjà

- Une conversation à deux montre la photo de la personne quand elle est reliée à une fiche qui a une photo (étape 14B).
- Un groupe montre une mosaïque des **initiales** de ceux qui y ont écrit récemment (étape 16B). La note de l'époque refusait de rapprocher un auteur d'une fiche : un auteur n'est qu'un nom, et un homonyme aurait montré la mauvaise photo.

## Ce qui change

- Dans la mosaïque d'un groupe (liste et résumé), l'en-tête de la conversation, les bulles et l'onglet Participants, un auteur récent montre **la photo de sa fiche** quand une seule fiche porte exactement son nom (casse et accents ignorés) et qu'elle a une photo. Sinon, son initiale, comme avant.
- Deux fiches du même nom : aucune photo. C'est la même règle que pour les mails (`photosByEmail`), appliquée au nom (`photosByName`, `src/domains/crm/photos.ts`).
- L'auteur n'est toujours pas relié à la fiche : rien n'est écrit, c'est une image à l'écran. Rien pour une conversation privée ou exclue (le portrait n'y existe pas).

## Limites

- Seuls les auteurs du portrait (les trois derniers à avoir écrit) reçoivent leur photo dans les bulles et Participants ; un auteur plus ancien garde ses initiales.
- Les sources ne donnent ni photo de groupe ni liste de membres : la mosaïque reste faite de ceux qui ont écrit récemment.
- Un nom écrit autrement dans la messagerie que sur la fiche (surnom, prénom seul) ne trouve pas de photo.

## Tests

- Intégration (`contacts-photos.integration.ts`) : nom exact sans casse ni accents, homonymes, fiche sans photo, fiche archivée.
- Bout en bout (`v7-messages-filtres.spec.ts`) : une fiche fictive avec photo prend la place de son initiale dans la mosaïque et dans les bulles ; les deux autres auteurs gardent la leur ; axe.
