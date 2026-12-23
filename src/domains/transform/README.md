# `src/domains/transform` — « Transformer en… »

Créer, dans son module, un élément depuis un mail ou un message (Communication V7, 12.2). Ce dossier ne crée rien
lui-même : il prépare, appelle la fonction publique du module visé, relie et évite les doublons.

| Fichier        | Rôle                                                                                                         | Base |
| -------------- | ------------------------------------------------------------------------------------------------------------ | ---- |
| `kinds.ts`     | Les neuf destinations, leurs libellés et leur module ; les formes échangées avec l'écran                     | non  |
| `transform.ts` | `prepareTransform` (lecture seule), `applyTransform` (tout ou rien, verrou, empreinte), `sourcesOf` (retour) | oui  |

- **Table** : `transformations` (source, sorte, élément créé, empreinte ; jamais de contenu).
- **Émis** : `communication.transformed` (d'où, vers quoi). **Écoutés** : aucun.
- **Écrans** : bouton dans le fil et la page d'un mail, actions d'un message ; `SourceLinks` sur les pages des éléments.
- **Règles** : une conversation exclue est introuvable, une privée ne préremplit rien ; un calendrier partagé n'est jamais
  choisi d'office ; aucune IA ne lit la source ni ne confirme.
