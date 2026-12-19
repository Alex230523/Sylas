# `src/domains/health` — module Santé (lot 3)

Compléments et médicaments, prises du jour, problèmes de santé, soignants, rendez-vous médicaux, vaccins, et la liste de courses. Cahier des charges : [docs/cahier-des-charges/sante.md](../../../docs/cahier-des-charges/sante.md). Décision : [ADR 0024](../../../docs/decisions/0024-sante-chiffree.md).

**Zone sensible.** Tout ce qui dit quelque chose est chiffré (`secure.ts`, contexte propre à la ligne et à la colonne) ; les éléments portent un titre générique ; le trousseau n'est passé aux fonctions de lecture que dans la zone santé (connexion de moins de 30 minutes). Sans trousseau, une fonction rend des heures et des nombres, jamais un nom. Rien de ce module ne part chez Claude.

## Fichiers

| Fichier            | Rôle                                                                                                                                                                                                                                                                                                                        | Pur ? |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts`        | Types et unités, dose (« 2 gélules »), titres génériques, créneaux d'un jour, rythme (« lun., mer. à 08:00 »), jours de stock, heure d'un créneau (« 8 h »)                                                                                                                                                                 | oui   |
| `secure.ts`        | Contextes de chiffrement (`HEALTH_CONTEXT`) et `seal` / `open`                                                                                                                                                                                                                                                              | oui   |
| `treatments.ts`    | Traitements : lecture, création, modification, « J'ai racheté », retrait ; épisode de stock bas (`untreatedLowStock`, `markLowStockHandled`, `endLowStockEpisode`)                                                                                                                                                          | non   |
| `intakes.ts`       | Prises : créneaux du jour (`daySchedule`, avec ou sans noms), prise notée (pris / sauté, stock ajusté, verrou contre le double appui), « C'est pris » et « Pas ce soir » pour un créneau exact (`confirmSlot`, `skipSlot` : traitement verrouillé, une prise déjà notée n'est jamais réécrite — plan unique 20), historique | non   |
| `records.ts`       | Problèmes de santé, vaccins (et rappels à prévoir), soignants (personnes du CRM), rendez-vous (avec événement d'agenda au titre neutre)                                                                                                                                                                                     | non   |
| `shopping.ts`      | Liste de courses : ajout, coché, retrait, vider ; ligne ajoutée par la règle de stock (une ouverte par traitement)                                                                                                                                                                                                          | non   |
| `measures.ts`      | Mesures d'Apple Santé (lot 5) : sortes, unités, libellés, durées (« 7 h 05 »), valeurs lisibles (« 78,4 kg »)                                                                                                                                                                                                               | oui   |
| `dossier.ts`       | Fiche de base (JSON chiffré), prises de sang et leurs valeurs (une ligne chiffrée par valeur), génome (rsid et génotype compressés puis chiffrés) et marqueurs suivis                                                                                                                                                       | non   |
| `lab-format.ts`    | Prises de sang : repère bas / haut / dans la norme, lecture d'un compte rendu collé, clé d'une analyse, séries par analyse (courbes)                                                                                                                                                                                        | oui   |
| `genome-format.ts` | Génome : fournisseur reconnu, lecture du fichier brut (23andMe, AncestryDNA, MyHeritage, FamilyTreeDNA), texte compact trié, génotype d'un rsid                                                                                                                                                                             | oui   |
| `metrics.ts`       | Mesures d'Apple Santé (lot 5) : enregistrement par sorte et par jour (chiffré, remplacé si renvoyé), lecture avec le trousseau, couverture (sortes et jours, sans valeur)                                                                                                                                                   | non   |

## Tables (migration 0015)

| Table                   | Contenu                                                                                                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `health_treatments`     | Un traitement par élément `health_record` : type, nom et consignes chiffrés, discret, unité, dose, heures, jours, début, fin, stock, seuil, épisode de stock bas, en cours |
| `health_intakes`        | Une prise : traitement, créneau (heure prévue, ou réelle pour « au besoin »), pris ou sauté                                                                                |
| `health_conditions`     | Problèmes de santé : titre et notes chiffrés, en cours ou résolu, dates                                                                                                    |
| `health_practitioners`  | Une personne du CRM marquée soignant, spécialité chiffrée                                                                                                                  |
| `health_appointments`   | Rendez-vous : date, soignant, motif et notes chiffrés, événement de l'agenda relié                                                                                         |
| `health_vaccines`       | Vaccins : nom et notes chiffrés, date, rappel prévu                                                                                                                        |
| `shopping_list_items`   | Lignes de la liste de courses : libellé, quantité, ajoutée par Alex ou par SYLAS (traitement relié), cochée                                                                |
| `health_profile`        | (migration 0032) La fiche de base : une ligne, un JSON chiffré (`health:profile:data`)                                                                                     |
| `health_lab_reports`    | (migration 0032) Une prise de sang par élément `health_record` (« Prise de sang ») : date, soignant, laboratoire et notes chiffrés                                         |
| `health_lab_results`    | (migration 0032) Une valeur : analyse, valeur, unité et norme dans un JSON chiffré lié à la ligne                                                                          |
| `health_genome`         | (migration 0032) Le génome : fournisseur chiffré, date du test, nombre de variants, « rsid génotype » compressé puis chiffré                                               |
| `health_genome_markers` | (migration 0032) Marqueurs suivis : rsid, libellé, note et génotype chiffrés                                                                                               |
| `health_metrics`        | (migration 0018, lot 5) Une mesure d'Apple Santé par sorte et par jour : valeur chiffrée (contexte `health:metric:<id>:value`), reçue quand                                |

## Événements

- **Émis** : `health.intake_recorded` (statut et nombre seulement ; pour un créneau, sans élément), `health.metrics_received` (lot 5 : nombre et sortes de mesures, émis par la réception d'Apple Santé du module Sport), `shopping.list_changed` (action, automatique ou non), `health.record_changed` (fiche, génome ou marqueur ; créé, modifié ou retiré), plus `item.*` et `link.*` du socle. L'audit note `health.record_viewed` (ouverture de la zone, avec la page), `health.record_deleted`, `health.genome_uploaded` (nombre de variants) et `health.genome_deleted`, sans contenu.
- **Écoutés** : aucun. Les règles « Rappels de prise et stock » et « Rappels de vaccin » sont dans `src/automations/health-reminders.ts`.

## Limites

- Le contenu chiffré n'est pas cherchable (voulu).
- « Retirer » archive l'élément ; le contenu reste chiffré en base en attendant une purge générale des éléments archivés.
- Les mesures d'Apple Santé (lot 5) arrivent par le module Sport (`ingestHealthExport`) ; elles ne se lisent qu'avec le trousseau, donc dans la zone santé (`/sante/mesures`) ou par le worker (forme du jour, habitudes cochées seules). Ni tension ni glycémie pour l'instant.
