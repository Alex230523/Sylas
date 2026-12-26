# Atlas — la photo de couverture du bilan de l'année (26/12/2026)

Suite de « Mon année en voyages ». Branche `claude/atlas-couverture-bilan`.

## Ce qui change

- **Voyages › Mon année** : sous le titre, une photo de couverture. C'est la couverture d'un voyage de l'année (celle qu'Alex voit déjà sur la fiche du voyage), avec le nom du voyage en légende et un lien vers ses photos.
- **Régler le bilan** : « Photo de couverture » — Automatique, Aucune, ou celle d'un voyage de l'année au choix.
- La photo part aussi dans le PDF (impression du navigateur) de la version privée.
- **Vidéo du bilan** : quand il y a une couverture, la vidéo ouvre sur elle (plein cadre, titre du bilan et nom du voyage en bas), puis la carte de l'année, puis les séquences — une diapositive de plus, soit trois secondes et demie. Si la photo ne se lit pas au moment d'enregistrer (Immich éteint), la vidéo commence par la carte, comme avant.

## Règles

- **Automatique** : le voyage de l'année qui a le plus de photos favorites, puis le plus de photos, puis le plus long, puis le premier de l'année.
- **Le choix d'Alex l'emporte** tant que le voyage est un voyage de l'année avec une couverture. Si ce voyage est retiré, ou n'a plus de couverture, le choix redevient automatique.
- **Jamais dans l'aperçu de partage** : ni la photo, ni le nom du voyage en légende. (Le prompt demande de masquer les métadonnées des photos avant tout partage : ici la photo n'y est pas du tout.)
- **Aucune photo n'est copiée** : seul le choix est gardé. L'image passe par la route privée des photos de voyage, qui ne sert qu'une photo rattachée à un voyage et garde la clé d'Immich côté serveur.
- **Immich pas branché, ou branchement suspendu** : pas de couverture, et le réglage dit pourquoi. Un enregistrement fait ce jour-là ne touche pas au choix déjà gardé.
- Mêmes voyages que le reste du bilan : datés, commencés, touchant l'année.

## Comment

- Migration `202612261015_bilan_couverture.sql` : colonnes `travel_year_reviews.cover_trip_id` et `cover_hidden`. Additive ; non appliquée en production.
- `year-review.ts` : `pickReviewCover` (pur), `YearReview.cover`. `review-video.ts` : diapositive « photo » ; `review-video.tsx` la charge par la route privée (même origine) et la dessine. `year-review-store.ts` : `yearCoverCandidates`, couverture dans `saveReviewCustomization`.
- Pas de nouvelle action (`travel.year_review.save` porte le choix), de route ni de dépendance.

## Ce que ce lot ne fait pas

- La photo dans la carte en image (SVG, PNG).
- Choisir une photo précise pour le bilan : on choisit un voyage, et c'est sa couverture qui sert (elle se change sur la fiche du voyage).
- Une couverture pour un lieu.
