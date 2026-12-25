# Santé : fiches de compatibilité des appareils envisagés (lot B, troisième partie)

- **Date** : 24 décembre 2026
- **Branche** : `claude/sante-compatibilite`, partie de `main` à `7158e96`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », sections 3.2 à 3.5 et 9 (lot B : fiches de compatibilité). Aucune migration, aucune décision nouvelle.

## Ce qui change

**Santé › Appareils › « Avant d'acheter : ce que disent les marques »** : quatre fiches (`src/domains/health/device-compat.ts`), chacune avec ce que l'application de la marque dit écrire dans Apple Santé parmi ce que SYLAS lit, ce qui reste dans l'application, le coût récurrent, des notes, les sources et la date du relevé. Trois niveaux de preuve : « dit par la marque », « rapporté par des utilisateurs ou la presse », « non vérifié ». Une fiche « non vérifié » ne liste aucune mesure.

## Ce qui a été relevé le 24 décembre 2026

| Appareil                           | Vers Apple Santé (parmi ce que SYLAS lit) | Coût récurrent                                                                                         | Preuve                           |
| ---------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------- |
| Renpho (application Renpho Health) | poids, graisse %, IMC, masse maigre       | aucun mentionné                                                                                        | fiche App Store de l'application |
| Withings                           | non relu                                  | Withings+ demandé pour un compte créé à partir du 13 octobre 2026 ; gratuit pour un compte plus ancien | page d'aide Withings, presse     |
| Hume Body Pod                      | non vérifié                               | Hume Plus facultatif                                                                                   | presse                           |
| Garmin Index S2                    | poids, graisse %                          | aucun mentionné                                                                                        | forum Garmin                     |

## Ce qui n'a PAS pu être vérifié

- Les pages de Renpho (FAQ, fiche de la MorphoScan Nova), de Hume (FAQ) et de Withings (page d'aide en français) n'ont pas pu être ouvertes depuis la session ; la page d'aide de Garmin s'est ouverte sans contenu utile. Les relevés viennent de la fiche App Store de Renpho Health, d'extraits de la page d'aide de Withings, de la presse et du forum Garmin.
- L'export de fichier de Renpho et son contenu ; les mesures que Hume écrit dans Apple Santé ; la liste exacte de Withings et de Garmin ; les prix en euros.
- Rien de propre à la MorphoScan Nova ou à l'Elis 2X : la fiche vaut pour l'application Renpho Health en général.

## Tests

- Unitaires : `tests/unit/sante-compatibilite.test.ts` (2 : date, sources en https, sortes du catalogue, rien listé quand rien n'est vérifié).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (section visible, avertissement, lien sourcé).

## À refaire

Relire les sources avant un achat : ces conditions changent (Withings l'a montré en octobre 2026). Mettre à jour `COMPAT_CHECKED_ON` et les fiches en même temps.
