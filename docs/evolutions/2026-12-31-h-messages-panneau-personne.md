# Messages : le panneau de la personne à côté de la conversation

- **Date** : 31 décembre 2026
- **Branche** : `claude/messages-suite`, partie de `main` à `ca1d9ef8`
- **Demande d'Alex** : maquette « À valider · Messages », nouveauté 2 (validée le 24/12, relancée le 31/12 : « les 4 »).

## Ce qui change

- Dans une conversation à deux reliée à une fiche, un panneau dit qui est la personne : son prochain anniversaire (jour, dans combien de jours, âge si l'année est connue), la dernière rencontre notée, les canaux par lesquels on se parle, une idée de cadeau, et un lien « Fiche complète ».
- Il se range à droite de la conversation quand la colonne fait au moins 640 px (grand écran, menu des Messages replié). Sinon c'est un bandeau au-dessus de la conversation : sur un écran de 1440 px, la colonne est trop étroite pour deux.
- Rien pour un groupe, rien si la fiche est introuvable. Une ligne sans donnée ne s'affiche pas (sauf « Dernière rencontre : aucune notée »).

## Comment c'est fait

- `src/domains/crm/person-panel.ts` (`personPanel`) : lecture seule, à partir de la fiche, de la fiche compacte, des rencontres et des cadeaux. L'idée de cadeau est d'abord un cadeau au statut « idée », sinon la première ligne du champ « Idées cadeaux ». Les notes n'en font pas partie.
- `POST /api/contacts/panneau { personId }` : en POST, comme la fiche compacte.
- `src/components/messages/person-panel.tsx` : `WithPerson` mesure la colonne (`ResizeObserver`) plutôt que la fenêtre, parce que le menu et la liste se replient.
- La fiche compacte ouverte par le nom ne change pas.

## Tests

- Intégration : `tests/integration/messages-panneau-personne.integration.ts` (3).
- Bout en bout : `tests/e2e/v7-fiche-flottante.spec.ts` (bandeau à 1440 px, panneau à droite à 1920 px menu replié, axe dans les deux cas).

## Reste à faire

- Nouveauté 1 de la même maquette : la bulle « SYLAS propose » (un rendez-vous repéré dans la conversation, ajouté à l'agenda en un clic). Rien n'est codé.
- Le lien de parenté (« Sœur ») ne s'affiche que s'il est noté comme relation sur la fiche.
