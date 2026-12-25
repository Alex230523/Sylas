# 2026-12-25 — E — Moins de code sur chaque page

Deuxième suite de l'audit de vitesse du 25/12/2026. Rien ne change à l'écran.

## Le constat

Chaque page privée chargeait 792 Ko de JavaScript (246 Ko compressés). Dedans, la fenêtre de rédaction des mails :
son hôte, posé dans la coquille pour que les brouillons survivent à un changement de page, importait la fenêtre
entière, et par elle l'éditeur, les contrôles avant envoi et les schémas de validation (Zod).

## Ce qui change

- `composer-host.tsx` charge `ComposerWindow` à la demande (`next/dynamic`, sans rendu serveur) : le code arrive à
  la première ouverture d'une fenêtre, ou au retour d'un brouillon resté ouvert.
- `recipients.ts` : `formatRecipients` sort de la fenêtre, l'hôte en a besoin sans elle.
- `DOC_VERSION` (module aux schémas) est lu au moment de créer un mail vide, plus à l'import.

Mesuré sur la page Courses : **792 Ko → 567 Ko** (14 fichiers → 11), soit 28 % de moins à télécharger et à lire par
le navigateur à chaque première ouverture.

## Tests

- `tests/e2e/code-leger.spec.ts` (projet `code-leger`) : une page simple reste sous 620 Ko de code ; l'hôte répond
  toujours (sans compte de mail, il le dit). Le plafond se relève par `SYLAS_JS_BUDGET_KB` si un ajout le justifie.
- Les six suites de la rédaction (`v7-mails-redaction`, `-enrichi`, `-reponses`, `-style`, `v7-redaction-assistant`,
  `v7-suivis`) passent sur cette construction.

## Laissé de côté

- La copie hors ligne redemandée à chaque ouverture complète : l'espacer la rendrait moins fraîche hors ligne (une
  tâche ajoutée juste avant de perdre le réseau pourrait manquer). À décider avec Alex.
- Les requêtes de la coquille en double (modules, apparence) : 3 ms au total sur la base de test, gain trop faible
  pour le risque.
