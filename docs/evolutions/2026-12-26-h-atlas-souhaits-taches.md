# Atlas — les tâches d'un souhait (26/12/2026)

Suite des [liens et compagnons d'un souhait](2026-12-26-d-atlas-souhaits-liens-compagnons.md). Même branche que [les souhaits comparés à l'agenda](2026-12-26-f-atlas-souhaits-agenda.md) (`claude/atlas-souhaits-agenda`) : même panneau de la fiche.

## Ce qui change

- **Fiche d'un lieu souhaité**, panneau « Souhait » : une liste « À faire » et un petit formulaire (titre, échéance facultative).
- **« En faire un voyage »** : les tâches encore ouvertes du souhait rejoignent la checklist du voyage.

## Règles

- **Ce sont de vraies tâches** du module Tâches, dans le contexte personnel, reliées au lieu par le lien « Prépare ». Elles se cochent, se modifient et se retirent dans Tâches ; la fiche du lieu les crée et les liste (ouvertes d'abord, par échéance ; une tâche faite reste, barrée).
- **Module Tâches éteint** : rien n'est lu ni montré, rien ne s'ajoute.
- 30 tâches ouvertes au plus par souhait. Le lieu doit être un souhait.
- **Devenu un voyage** : chaque tâche encore ouverte gagne un second lien « Prépare » vers le voyage. Elle reste reliée au lieu. Une tâche déjà faite ne suit pas.
- **Fusion de deux fiches** : les tâches de la fiche absorbée passent toujours à la fiche gardée (ce sont de vraies tâches, on ne les perd pas), même quand son détail de souhait, lui, n'est pas repris. L'aperçu de la fusion les compte.
- **Couche d'actions** : `travel.wish.task.add`, faite seule par une IA (« préparer »).
- Aucun événement nouveau : la création de la tâche et son lien émettent les leurs (`item.created`, `link.created`), sans le titre.

## Comment

- `src/domains/travel/wish-extras.ts` : `wishTasks`, `addWishTask`, `carryWishTasks` (appelée par `planWish`).
- `src/domains/travel/place-merge.ts` : déplace les liens « Prépare » des tâches ; `MergePreview.tasks`. L'événement `travel.place_merged` ne change pas.
- Route `POST /api/voyages/lieux/[id]/souhait/taches`. Pas de migration ni de dépendance.

## Ce que ce lot ne fait pas

- Cocher ou retirer une tâche depuis la fiche du lieu (lien vers Tâches).
- Une checklist type pour un souhait.
- Les documents d'un souhait.
- Les tâches d'un souhait dans l'export et dans les réponses de l'assistant.
