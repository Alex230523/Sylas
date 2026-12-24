# Santé : importer un fichier de mesures (lot B, deuxième partie)

- **Date** : 24 décembre 2026
- **Branche** : `claude/sante-import-fichier`, partie de `main` à `171f5c4`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », sections 3.2 et 9 (lot B : « import générique documenté »). S'appuie sur l'[ADR 0058](../decisions/0058-observations-de-sante.md) (source `file` déjà prévue) ; pas de décision nouvelle, aucune migration.

## Ce qui change

- **Santé › Mesures › Importer** (`/sante/mesures/import`, zone protégée), lié depuis Santé › Appareils :
  1. Alex choisit un fichier CSV (1 Mo, 20 000 lignes, 60 colonnes au plus). Il est lu dans le navigateur pour **décrire ses colonnes sans montrer une valeur** (titre, nombre de cellules remplies, « des nombres », « des dates », « du texte »).
  2. Il dit ce que contient chaque colonne (la date, l'heure à part, une mesure du catalogue et son unité, les deux chiffres d'une tension), le format des dates, l'heure à utiliser pour les lignes sans heure, et d'où vient le fichier.
  3. **Vérifier sans rien écrire** : le serveur refait toute la lecture et annonce ce qui serait ajouté, corrigé, déjà là, écarté et pourquoi.
  4. **Importer** n'est proposé qu'après cette vérification, pour la même correspondance.
- **Rien n'est deviné** : une colonne non désignée n'est pas importée ; une unité se choisit dans la liste de la mesure ; une ligne sans heure n'est gardée que si Alex donne l'heure ; valeur illisible, hors bornes, fraction prise pour un pourcentage, tension sans ses deux chiffres : écartées et comptées.
- **Pas de doublon** : le même fichier deux fois ne crée rien ; une valeur changée dans le fichier corrige la sienne ; une mesure déjà reçue d'une autre source (Apple Santé, saisie) **à la même minute** n'est pas reprise ; une observation retirée par Alex ne revient pas.
- **La vérification dit vrai** : elle passe par le même code que l'import, puis revient à un point de reprise (y compris dans la transaction de la couche d'actions, cas couvert par un test après un défaut trouvé par le test de bout en bout).
- Le texte du fichier n'est gardé nulle part. Les observations sont chiffrées comme les autres, source « Fichier importé », avec la provenance notée par Alex. Audit `health.file_imported` (nombres de lignes, jamais une valeur ni un nom de fichier).
- Les six sortes du catalogue jusqu'ici sans source (masse musculaire, masse musculaire squelettique, masse minérale osseuse, eau corporelle, métabolisme de base, indice de graisse viscérale) peuvent maintenant arriver par fichier. Les cinq premières s'affichent dans « Composition corporelle » ; l'indice de graisse viscérale reste masqué de cette section (il se lit dans « Observations à leur heure » et le rapport).
- Action `health.import.run` (connexion récente, interdite aux agents), route `POST /api/medical/import` (1,5 Mo).

## Tests

- Unitaires : `tests/unit/sante-import.test.ts` (7 : CSV, colonnes sans valeur, nombres et dates, plan, heure choisie, conversions, correspondances refusées).
- Intégration : `tests/integration/sante-import.integration.ts` (6 : vérification dans la transaction d'un appelant, vérification sans écriture, import chiffré, idempotence et correction, doublon d'une autre source et observation retirée, fichiers refusés).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (zone verrouillée, route refusée sans reconfirmation, colonnes sans valeur, vérification, import, revérification, provenance dans Appareils).

## Limites

- **Aucun vrai fichier d'export n'a été vu** (Renpho, Withings, Garmin…) : l'import est générique, la correspondance est à faire à la main à chaque fois. Une correspondance enregistrée par marque viendra avec un vrai export.
- CSV seulement (pas d'Excel) ; pas de mesures par membre ; heures lues à l'heure de Bruxelles ; un fichier dont les nombres portent leur unité dans la cellule (« 72 kg ») est écarté.
- Le rapprochement avec une autre source se fait à la minute près : une même pesée écrite par deux chemins avec plus d'une minute d'écart donnerait deux observations.

## Reste à faire (lot B)

Correspondances enregistrées par marque (sur de vrais exports), mesures par membre et silhouette, fiches de compatibilité par marque, priorité par sorte entre deux sources, lien vers l'inventaire.
