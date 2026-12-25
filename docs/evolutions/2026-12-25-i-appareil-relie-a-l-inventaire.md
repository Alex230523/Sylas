# Santé : une fiche d'appareil reliée à son objet de l'inventaire (lot B)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-appareil-inventaire`, partie de la branche de la PR #256 (elle touche les mêmes fiches) ; à ouvrir sur `main` une fois #256 fusionnée
- **Demande d'Alex** : « Lien avec l'inventaire » (25 décembre 2026). Pas de décision nouvelle, **aucune migration**.

## Ce qui change

- **Santé › Appareils** : sur chaque fiche, « Objet de l'inventaire » (liste des objets de l'inventaire). La fiche montre alors un lien vers l'objet et la fin de sa garantie quand l'inventaire la connaît.
- **Le lien n'est écrit que dans la fiche d'appareil, chiffrée.** L'inventaire n'en sait rien : la page de l'objet, les proches qui voient l'inventaire, les liens entre éléments (`item_links`) ne disent pas qu'un objet est un appareil de santé.
- Un objet retiré de l'inventaire : la fiche le dit (« n'est plus dans l'inventaire »), elle n'est pas cassée.
- Enregistrer un lien vers un objet absent est refusé.

## Code

- `src/domains/health/devices.ts` : champ `inventoryItemId`, vérifié à l'enregistrement.
- `src/app/(owner)/sante/appareils/page.tsx`, `src/components/health/device-forms.tsx`.

## Tests

- Intégration : `tests/integration/sante-appareils.integration.ts` (lien gardé, absent des données en clair et de `item_links`, objet inconnu refusé, objet retiré toléré).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (objet choisi sur la fiche, lien vers sa page).

## Limites

- Le lien se lit depuis la fiche seulement : la page de l'objet n'a pas de retour vers Santé, exprès.
- La liste propose tous les objets de l'inventaire, sans filtre.
