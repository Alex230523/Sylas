# Messages : les photos et vidéos récentes s'affichent sans demande

- **Date** : 1er janvier 2027
- **Branche** : `claude/messages-medias-directs`, partie de `main` après la fusion de #393
- **Demande d'Alex** : « Pouvoir afficher photo, story et réel/vidéo en temps réel sans devoir à chaque fois faire la demande ? » Dernier point de la maquette « À valider · Messages simplifiés ».

## Ce qui change

- À l'ouverture d'une conversation, ses **dix dernières photos et vidéos** sont demandées d'office (`autoMediaKeys`, `src/domains/messages/media-format.ts`). Elles s'affichent dès que la relève du Mac les a apportées, sans appui.
- Gardent leur bouton, comme avant : un document, un vocal, une pièce plus ancienne, une pièce de plus de 20 Mo, une pièce en échec (« Réessayer »). La galerie ne demande rien d'office.
- Rien d'autre ne bouge : même file de demandes, même relève, même chiffrement, même effacement après 7 jours. Pas de migration.

## Limites, à dire à Alex

- Le Mac doit être allumé avec Beeper ouvert : sinon la photo reste « Demandé », et vient plus tard.
- La relève apporte cinq fichiers par passage : dix photos demandent deux passages.
- Un réel ou une story Instagram n'est pas un fichier que Beeper donne : il reste un lien à ouvrir dans Instagram.
- Slack ne donne pas ses fichiers : rien n'est demandé.

## Tests

- Unitaires : `tests/unit/messages-media-format.test.ts` (types pris, limite, pièces écartées).
- Bout en bout : `tests/e2e/v7-messages-medias.spec.ts` (deux photos apportées sans appui, ni le vocal ni le document ; un échec n'est pas redemandé d'office).
