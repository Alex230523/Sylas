# Messages : le panneau de la personne et « SYLAS propose » un rendez-vous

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

## « SYLAS propose » un rendez-vous (nouveauté 1, même branche)

- Quand un message de la conversation dit un jour précis et une heure (« Dîner d'anniversaire demain à 19h »), une bulle sous le fil propose de l'ajouter à l'agenda. « Ajouter » crée un événement d'une heure, relié à la personne dans une conversation à deux, et donne son lien. « Ignorer » ne le repropose plus.
- Des règles, sans IA (`src/domains/engagements/meeting-detect.ts`) : il faut un jour précis ET une heure. « La semaine prochaine », un changement ou une annulation d'un rendez-vous existant ne proposent rien (ils ont déjà l'écran « Promesses et changements »).
- Rien pour une conversation privée ou exclue, pour un rendez-vous passé, ni si l'agenda a déjà un événement à cette heure. Messages relus : les 14 derniers jours. Une seule proposition à la fois, la plus récente.
- Le navigateur n'envoie que l'empreinte de la proposition : SYLAS relit la conversation avant de créer (`src/domains/engagements/meetings.ts`, action `engagements.meeting`, fermée aux agents).
- Migration `202612311814_messages_rendez_vous_proposes` : table `message_meeting_answers` (la réponse d'Alex et une empreinte, jamais la phrase).
- Tests : `tests/unit/meeting-detect.test.ts` (4), `tests/integration/messages-rendez-vous-proposes.integration.ts` (4), `tests/e2e/messages-rendez-vous.spec.ts` (3).

## Limites connues

- La durée est toujours d'une heure et le lieu n'est pas repris : ils se corrigent sur l'événement.
- Les règles lisent surtout le français. Une phrase comme « le train part demain à 19h » est proposée aussi : « Ignorer » sert à cela.
- Il faut un calendrier modifiable (Apple Calendar) ; sinon « Ajouter » affiche l'erreur de l'agenda.

## Reste à faire

- Le lien de parenté (« Sœur ») ne s'affiche que s'il est noté comme relation sur la fiche.
