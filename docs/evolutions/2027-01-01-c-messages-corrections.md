# Messages : la liste va jusqu'en bas, un lien HTML redevient une adresse

- **Date** : 1er janvier 2027
- **Branche** : `claude/messages-corrections`, partie de `main` à `038c4de6`
- **Demande d'Alex** (capture à l'appui) : « Pourquoi espace blanc vide comme ça ? Autant aller au bout. » Sur la même capture, un reel Instagram partagé s'affichait en HTML brut (`<a href="…" rel="noopener noreferrer" target="_blank">…</a>`).

## Ce qui change

- **La liste des conversations va jusqu'au bas de la carte** sur un écran large. Elle s'arrêtait à 65 % de la hauteur de l'écran ; avec un long fil ouvert à droite, un grand vide restait dessous. Elle prend maintenant la hauteur de la conversation ouverte et défile dedans (`contain: size` : sa propre longueur ne compte pas dans la hauteur de la carte). Rien ne change sous 800 px.
- **Un lien écrit en HTML redevient son adresse** (`src/domains/messages/plain-text.ts`) : l'écran la rend cliquable comme toute adresse. Quand le texte du lien dit autre chose que l'adresse, il est gardé, suivi de l'adresse entre parenthèses. Seuls les liens `http(s)` sont touchés ; le reste d'un texte qui parle de code reste écrit tel quel. Les messages déjà reçus en profitent : le nettoyage se fait aussi à la lecture.

## Tests

- Unitaires : `tests/unit/messages-plain-text.test.ts` (un cas de plus).
- Bout en bout : `tests/e2e/v7-messages-enregistres.spec.ts` vérifie que la liste finit au même niveau que la conversation ouverte.

## Non fait ici

- La refonte de l'écran (boutons en icônes, traduction sous le message, « lu », conversations en sourdine, fiche de contact) : maquette « À valider · Messages simplifiés », à valider avant de coder. Elle touchera `inbox.tsx` et `thread-conversation.tsx`, que la PR #383 (autre session, mosaïque de photos) modifie aussi : elle attend sa fusion.
