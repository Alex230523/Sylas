# Santé : centre des appareils (lot B, première partie)

- **Date** : 24 décembre 2026
- **Branche** : `claude/sante-appareils`, partie de `main` à `8a9ef0b`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », section 6. S'appuie sur l'[ADR 0058](../decisions/0058-observations-de-sante.md) (provenance des observations) ; pas de décision nouvelle.

## Ce qui change

- **Santé › Appareils** (`/sante/appareils`, zone protégée) :
  - **Mes appareils** : des fiches qu'Alex tient (nom, sorte, marque, modèle, chemin d'arrivée des mesures, nom sous lequel la source nomme l'appareil, coût récurrent et échéance notés à la main, notes). Une fiche est une note : elle ne branche rien.
  - **État d'une fiche**, d'après ce qui est reçu et rien d'autre : « Des mesures reçues » (avec les sortes, leur nombre et leur dernière date), « Noté, aucune mesure reçue », « Saisie à la main seulement », « À vérifier ». Jamais « branché » ni « testé » sur la foi de la fiche.
  - **Ce qui est reçu, par provenance** : pour chaque appareil ou application nommé par la source, les sortes reçues, leur nombre, la dernière date. Aucune valeur sur cette page.
  - **Effacer ces mesures** : toutes les observations d'une provenance, confirmé, définitif ; elles ne reviennent pas à un renvoi. Geste distinct de « retirer la fiche », qui garde les mesures.
  - **Ce que SYLAS sait lire aujourd'hui** : par Apple Santé, par l'API de Garmin, par saisie ; et ce qui ne l'est pas encore.
- Une fiche est **chiffrée en entier** (`health:device:<id>:data`) : elle dit quel appareil de santé Alex possède. C'est pourquoi le centre est dans la zone santé et non dans Réglages.
- Actions `health.device.create`, `.update`, `.remove`, `.erase_data` (connexion récente, interdites aux agents). Lien depuis Santé › Mesures et dans le plan du site.

## Migration

`202612241951_sante_appareils.sql` : une table nouvelle (`health_devices`). À appliquer au prochain déploiement, par Alex.

## Tests

- Unitaires : `tests/unit/sante-appareils.test.ts` (3).
- Intégration : `tests/integration/sante-appareils.integration.ts` (2 : fiche chiffrée, modifiée, retirée sans toucher aux mesures ; effacement d'une provenance seulement, sans retour au renvoi, poids du jour recalculé).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (zone verrouillée, fiche, lien à ce qui est reçu, aucune valeur affichée, 390 px, accessibilité, effacement, retrait).

## Limites

- Aucun appareil réel. Pas de fiche de compatibilité par marque (Renpho, Hume, Withings, Garmin Index) : elles demandent de vérifier la documentation de chaque marque au moment de les écrire.
- Pas de lien vers l'inventaire, pas de liste d'achat, pas de capteurs de Maison ici (ils sont dans Maison).
- Les mesures du jour d'origine (sommeil, pas…) n'ont pas de provenance par appareil : seules les observations en ont une.

## Reste à faire (lot B)

Import de fichier avec aperçu (Renpho d'abord, sur un vrai export), fiches de compatibilité par marque, priorité par sorte entre deux sources, lien vers l'inventaire.
