# Atlas — les documents d'un souhait (26/12/2026)

Suite des [tâches d'un souhait](2026-12-26-h-atlas-souhaits-taches.md). Même branche (`claude/atlas-souhaits-agenda`) : même panneau de la fiche.

## Ce qui change

- **Fiche d'un lieu souhaité**, panneau « Souhait » : une liste « Documents » (passeport, assurance, réservation…) avec, pour chacun, sa catégorie et sa date d'expiration (« expire le », « expiré depuis le »), un choix pour en relier un, un bouton pour le délier.

## Règles

- **Un lien, rien de plus** : une fiche du module Documents reliée au lieu par le lien « Lié à ». Le fichier reste dans Documents ; délier ne retire jamais le document.
- **On ne lit que** le titre de l'élément, la catégorie et la date d'expiration. Jamais le fichier, jamais un titre ou un nom de fichier chiffré.
- **Jamais un document de santé** : il n'est pas proposé, il est refusé si on le demande, et il n'est pas affiché même si un lien existe par ailleurs. L'accès aux Voyages ne donne aucun droit sur la Santé.
- **Module Documents éteint** : rien n'est lu ni montré, rien ne se relie.
- 20 documents au plus par souhait ; le lieu doit être un souhait.
- **Fusion de deux fiches** : les documents reliés à la fiche absorbée le deviennent à la fiche gardée, sans doublon ; l'aperçu les compte.
- **Couche d'actions** : `travel.wish.document.add` et `travel.wish.document.remove` demandent la validation d'Alex quand une IA les propose (elles touchent à un autre module).
- Aucun événement nouveau : le lien émet `link.created` et `link.deleted`, qui portent des identifiants, pas de titre.

## Comment

- `src/domains/travel/wish-extras.ts` : `wishDocuments`, `wishDocumentCandidates`, `addWishDocument`, `removeWishDocument`.
- `src/domains/travel/place-merge.ts` : `MergePreview.documents`, liens déplacés.
- Routes `POST /api/voyages/lieux/[id]/souhait/documents`, `DELETE …/documents/[document]`. Pas de migration ni de dépendance.

## Ce que ce lot ne fait pas

- Reprendre les documents du souhait sur le voyage quand il en devient un (la fiche d'un voyage ne liste pas de documents).
- Prévenir qu'un document expire avant la période visée par le souhait.
- Déposer un nouveau document depuis la fiche du lieu ; plus de 200 documents proposés.
- Les documents d'un souhait dans l'export et dans les réponses de l'assistant.
