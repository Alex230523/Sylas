# 2026-12-24 — L — Documents : « SYLAS propose » au dépôt

Fonction nouvelle des maquettes, validée par Alex le 24 décembre (page « À valider » du canevas, planche Documents).

## Ce qui change pour Alex

- Dès qu'un fichier est choisi (coffre de la page Documents, zone « Déposer »), SYLAS propose d'après **son nom** :
  la catégorie, un titre, la date du document et, pour une garantie datée, une échéance à deux ans. « Appliquer »
  remplit les champs, « Ignorer » referme la proposition. Rien n'est rempli sans ce clic.
- Dans « Déposer », la proposition porte sur la catégorie et le titre. Elle compte : un fichier nommé « passeport »
  est proposé en « Papiers d'identité », catégorie que Claude ne lit jamais.

## Choix

- **Le nom du fichier seulement.** Le fichier n'est ni ouvert ni envoyé pour faire la proposition : tout se calcule
  dans le navigateur, avant le dépôt, sans IA. En échange, « IMG_4521.jpg » ne propose rien, et un nom trompeur
  propose une mauvaise catégorie (d'où le clic pour valider).
- **L'échéance n'est proposée que pour une garantie datée** : deux ans, la garantie légale, avec la mention « à
  vérifier ». Pour un passeport ou un contrat, le nom ne dit pas l'échéance : rien n'est inventé.
- Une date à venir dans le nom n'est pas prise pour la date du document.
- La lecture du contenu par Claude après le dépôt (zone « Déposer ») ne change pas.

## Technique

- `src/domains/documents/suggest.ts` (pur) : `suggestFromFileName`, `isEmptySuggestion`.
- `src/components/documents/document-forms.tsx` : `FileSuggestionNote`, `suggestionFor`, branchés dans
  `VaultUploadForm` ; `src/components/drop/drop-zone.tsx` : même bloc dans `DropDocument`.
- Aucune migration, aucune dépendance, aucun style nouveau (le bloc est un `.alert`).

## Tests

- Unitaires : `tests/unit/documents-suggest.test.ts`.
- Bout en bout : `tests/e2e/documents-proposition.spec.ts` (projet `documents-proposition`).

## Reste

- Proposer d'après le **contenu** du PDF (SYLAS sait déjà lire le texte d'un contrat sur la machine) : plus juste,
  mais après le dépôt et hors des catégories sensibles.
