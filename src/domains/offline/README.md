# `src/domains/offline` — hors ligne (lot 19)

[ADR 0049](../../../docs/decisions/0049-hors-ligne-v1.md). Pas un module avec interrupteur : une copie des modules Tâches, Agenda et Notes, gardée sur l'appareil.

| Fichier       | Rôle                                                                                                                                                  |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snapshot.ts` | La copie envoyée au navigateur (`offlineSnapshot`) et la **version** d'un élément (`items.updated_at` en microsecondes, `lockedVersion` sous verrou)  |
| `queue.ts`    | Fichier pur, importé par la page : file d'attente du navigateur (créer, modifier, fusionner), réponses du serveur rangées, conflits, ce qui s'affiche |

L'application des opérations au retour du réseau est une affaire de la couche d'actions : [`src/actions/offline.ts`](../../actions/offline.ts). Le stockage chiffré et la synchro sont dans `src/components/offline/`, le service worker dans `public/sw.js`.

## Tables

- `offline_operations` : une ligne par opération reçue (identifiant choisi par le navigateur, action, issue, élément touché, version du serveur en cas de conflit, message de refus). Jamais le contenu. Gardée 90 jours.

## Événements

Aucun en propre : chaque opération passe par l'action du module (`tasks.create`, `tasks.update`, `calendar.event.create`, `notes.note.create`), qui émet ses événements et son audit comme en ligne.

## Limites

- Pas de suppression hors ligne ; une note existante ne se modifie pas hors ligne (sa mise en forme serait perdue).
- Une tâche créée hors ligne puis cochée avant la synchro n'est jamais envoyée.
