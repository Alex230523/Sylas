# Messages : le logo de la plateforme sur la pastille

- **Date** : 29 décembre 2026
- **Branche** : `claude/messages-logos`, partie de `main` à `3fe70424`
- **Demande d'Alex** : « Prends les vrais logos des entreprises de messages, pas juste les deux premières lettres de leur nom pour les bulles. » Puis : pas de réglage dans le menu, « tu le fais tout seul ».

## Ce qui change

- La pastille en bas à droite d'un avatar montre le logo de la plateforme (WhatsApp, Slack, Messenger, Instagram, LinkedIn ; iMessage, Telegram et Signal sont prévus) quand il est déposé. Sinon, rien ne change : deux lettres sur la couleur du canal.
- Aucun écran : le logo se dépose par l'action `messages.logo.set`. Un agent autorisé sur Messages peut le faire seul ; le retirer (`messages.logo.remove`) demande la validation d'Alex.

## Pourquoi en base et pas dans le dépôt

Un logo est une marque déposée et le dépôt est public (ADR 0051). Les images vivent donc dans la table `message_platform_logos` (migration `202612291818_messages_logos_plateformes`), et SYLAS les sert lui-même par `GET /api/messages/logos/:plateforme` (session d'Alex, `nosniff`, bac à sable, `ETag`).

## Comment c'est fait

- `src/domains/messages/logos.ts` : dépôt (type lu dans les octets, 48 Ko au plus), retrait, lecture. Événement `messages.logo_changed` : le nom de la plateforme, jamais l'image.
- La mise en page d'Alex lit la liste des plateformes qui ont un logo et la pose sur la coquille (`data-logos`). `globals.css` fait le reste : une règle par plateforme remplace les lettres par l'image. `Avatar` ne change pas.

## Tests

- Intégration : `tests/integration/messages-logos.integration.ts` (7) : dépôt, remplacement, refus (texte, plateforme inconnue, trop lourd), événement, retrait.
- Bout en bout : `tests/e2e/messages-logos.spec.ts` (3) : lettres sans logo, image avec, 401 sans session, axe.
- L'image d'essai est un carré d'un pixel : aucune marque dans les tests.

## Reste à faire

- Après déploiement et migration : déposer les cinq logos fournis par Alex le 29/12 (préparés en 96 × 96).
- La pastille « mail » (@) n'a pas de logo.
