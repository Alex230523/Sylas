# Santé : les tuiles d'Aujourd'hui au choix (fin du lot A)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-tuiles-aujourdhui`, partie de `main` à `d27b708`
- **Demande d'Alex** : « Je choisis moi-même » (25 décembre 2026), pour les tuiles « Santé générale » d'Aujourd'hui.
- **Migration** : `202612251704_sante_tuiles_aujourdhui` (table `health_today_tiles`, une ligne : les sortes choisies, jamais une valeur).

## Ce qui change

- **Santé › Mesures › Tuiles d'Aujourd'hui** (zone protégée, au sommaire) : des cases à cocher, une à six mesures. À six, les autres cases se grisent : la grille reste en 3 × 2.
- **Trois mesures de plus au choix** : fréquence cardiaque (moyenne du jour), énergie active par jour, graisse corporelle (dernière valeur).
- **Aujourd'hui › Santé générale** montre les tuiles choisies, dans l'ordre de la grille. Sans choix, les six d'avant : rien ne change tant qu'Alex ne touche à rien.
- **Verrouillé** : le résumé nomme les mesures choisies et dit combien ont déjà été reçues (« 4 mesures sur 5 »), toujours sans aucune valeur.
- Seules les mesures des tuiles choisies sont lues et déchiffrées (plus les pas et le poids, qui servent à « Sport, cette semaine »).

## Code

- `src/lib/health-tiles.ts` : catalogue étendu, `DEFAULT_HEALTH_TILES`, `MAX_HEALTH_TILES`, `normalizeTileKinds`, `healthTiles(…, kinds)`.
- `src/domains/health/today-tiles.ts` : `getTodayTiles`, `saveTodayTiles`, `todayTilesSchema`.
- Action `health.today_tiles.save`, route `PUT /api/medical/today-tiles`, formulaire `src/components/health/today-tiles-form.tsx`.
- `src/app/(owner)/page.tsx`, `src/components/today/health-grid.tsx`.

## Tests

- Unitaire : `tests/unit/health-tiles.test.ts` (choix, ordre, défaut, refus).
- Intégration : `tests/integration/sante-observations.integration.ts` (défaut, enregistrement, choix vide refusé, événement sans le choix, sorte inconnue ignorée).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (remplacer la VO2 max par la graisse corporelle, la voir sur Aujourd'hui, puis remise par défaut).

## Limites

- L'ordre des tuiles est celui de la grille, pas un ordre choisi.
- La graisse corporelle n'apparaît que si des observations existent (balance, import ou saisie).
