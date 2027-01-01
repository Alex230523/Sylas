# Santé

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 3   | 2/5        | 3/5     | Livré, en recette (lot 03) | `sante`     |

Compléments, médicaments, rendez-vous et dossier de santé, chiffrés dans la base.

Depuis le 9 décembre 2026 ([évolution](../evolutions/2026-12-09-j-sante-en-trois-espaces.md)), la Santé a trois espaces : le **tableau de bord** (`/sante` : fiche de base, vaccins, à venir, dernière prise de sang, sport, mesures), le **dossier médical** (`/sante/dossier` : consultations, prises de sang, problèmes de santé, soignants, traitements) et le **génome** (`/sante/genome`). Les prises du jour et les mesures gardent leurs pages. Toutes sont dans la zone protégée.

## Fonctionnalités

- Compléments et médicaments : posologie, rappels, bouton « pris », stock. — **Livré** : quantité par prise et unité, heures (ou « au besoin »), jours de la semaine, début et fin, consignes, stock et seuil, « J'ai racheté », discret ou non ; prises du jour (« C'est pris » pour un créneau, ou pris / sauté un par un) et historique de 14 jours.
- Problèmes de santé et historique. — **Livré** (en cours ou résolu, dates, notes).
- Médecins et rendez-vous. — **Livré** : soignants choisis dans le CRM (spécialité chiffrée), rendez-vous avec motif et notes, dans Apple Calendar sous un titre neutre si Alex le veut.
- Vaccins. — **Livré** (date, rappel prévu, notes) ; sur le tableau de bord depuis le 9 décembre 2026, avec les rappels des 90 prochains jours.
- Fiche de base. — **Livré** (9 décembre 2026) : groupe sanguin, allergies, contacts d'urgence, médecin traitant (choisi parmi les soignants), mutuelle, don d'organes, taille, notes ; un seul JSON chiffré.
- Contacts d'urgence. — **Livré** (plan unique 36) : plusieurs fiches du CRM, dans l'ordre d'appel, chacune avec un numéro préféré et un lien facultatif (partenaire, parent, enfant…). Le texte libre de la fiche reste tel quel ; SYLAS propose les fiches qu'il semble nommer (même numéro, prénom et nom), et rien n'est relié sans un geste. Une fiche modifiée, fusionnée ou retirée dans Contacts se lit à l'affichage : nouveau nom, numéro disparu signalé, contact qui suit la fiche gardée, ou nom et numéro notés gardés. La relation reste dans la Santé : la fiche du contact, son historique, les notifications et les journaux n'en disent rien.
- Prises de sang et historique. — **Livré** (9 décembre 2026) : date, soignant qui l'a demandée, laboratoire, notes, et les valeurs (analyse, valeur, unité, norme basse et haute), chacune chiffrée. Le compte rendu se colle (une analyse par ligne) et remplit le tableau ; une valeur hors norme est marquée « bas » ou « haut » ; chaque analyse mesurée au moins deux fois a sa courbe, avec la zone normale en fond.
- Consultations. — **Livré** : l'historique des rendez-vous passés et de leurs notes, dans le dossier médical.
- Génome. — **Base livrée** (9 décembre 2026) : le fichier brut d'un test (23andMe, AncestryDNA, MyHeritage, FamilyTreeDNA) réduit à « rsid génotype », compressé et chiffré (le fichier lui-même n'est pas gardé) ; des marqueurs suivis (rsid, libellé, note) dont SYLAS retrouve le génotype. Aucune interprétation, rien chez Claude. À compléter avec Alex.
- Documents médicaux. — **Livré** dans le coffre chiffré du module Documents (catégorie « Santé »).
- Liste de courses. — **Livré**, dans SYLAS seulement (choix d'Alex au début du lot, pas dans Rappels d'Apple). Depuis le 30 décembre 2026 ([ADR 0080](../decisions/0080-listes-de-courses-par-magasin.md)) : plusieurs listes, une par magasin ; « À ranger » pour ce qui n'a pas de magasin (dont ce que SYLAS ajoute seul) ; tri par magasin, par rayon ou par ordre d'ajout ; un article se range par un menu ou en le glissant ; une liste se relie à un rendez-vous de l'agenda, qui l'affiche. Un seul champ pour ajouter plusieurs articles d'un coup (« lait, 2 œufs »). Routes `/api/shopping/listes` (+ `/[id]`), `/api/shopping/[id]/liste`. En mode magasin, « Courses finies » range le panier de la liste ouverte, laisse sur la liste ce qui n'a pas été trouvé, et crée dans l'inventaire les articles cochés « objet à garder » ; un consommable de l'inventaire passé sous son seuil arrive dans « À ranger », et « Courses finies » le remet en stock. Chaque liste a son ordre de rayons, celui du magasin.
- Mesures d'Apple Santé. — **Livré au lot 5** ([ADR 0028](../decisions/0028-sport-apple-sante-et-strava.md)) : sommeil (et ses phases), variabilité cardiaque, pouls au repos, poids, pas, pleine conscience, énergie active, regroupés par jour et chiffrés ; écran `/sante/mesures` (zone protégée) avec la forme du jour, les moyennes sur 7 et 30 jours, les pesées et les 30 derniers jours. Depuis le 9 décembre 2026 ([évolution](../evolutions/2026-12-09-d-graphiques-des-mesures.md)) : des courbes du sommeil, de la VFC et du pouls au repos (30 ou 90 jours) et du poids (un an), avec leurs valeurs en tableau. Plan unique, étape 12 : la VO2 max d'Apple Santé (migration 0060) et « Santé générale » sur Aujourd'hui (six tuiles, lues seulement après le contrôle serveur de la reconfirmation, refermées seules à l'expiration) — **En revue**.
- Observations à leur heure ([ADR 0058](../decisions/0058-observations-de-sante.md)) : pesées, graisse corporelle, masse maigre, IMC, taille, tour de taille, tension (deux chiffres de la même prise), saturation en oxygène et fréquence respiratoire reçus d'Apple Santé, chacun à son heure avec sa provenance, chiffrés ; sections « Composition corporelle », « Tension, oxygène et respiration » et « Observations à leur heure » de `/sante/mesures` ; une observation retirée ne revient pas ; saisie à la main ; courbes sur 7, 30, 90 jours ou 1 an ; comparaison à la période d'avant (composition, sommeil, VFC, pouls) ; ce qu'un envoi n'a pas gardé, par nom et raison, sans valeur. — **En revue** ([évolution](../evolutions/2026-12-24-e-socle-des-mesures.md)). Import de fichier, répartition par membre, centre des appareils : **à faire**.
- Nuits et air de la chambre ([ADR 0060](../decisions/0060-nuits-et-air-de-la-chambre.md), [évolution](../evolutions/2026-12-24-g-nuits-et-chambre.md)) : coupé par défaut ; par nuit, ce que les capteurs désignés ont relevé entre le coucher et le réveil ; calculé à l'ouverture, jamais stocké, jamais hors de la zone santé ; aucune cause affirmée. — **En revue**.
- Rapport de suivi ([ADR 0061](../decisions/0061-rapport-de-suivi.md), [évolution](../evolutions/2026-12-24-h-rapport-de-suivi.md)) : `/sante/mesures/rapport`, 7 ou 30 jours face à la période d'avant (jours mesurés, écart, provenance, à vérifier), fichier CSV ou JSON après une connexion récente ; calculé sur place, jamais stocké ni envoyé. — **En revue**.

## Données et connecteurs

Saisie dans SYLAS. Apple Santé par Health Auto Export (lot 5) : les mesures arrivent avec les séances sur `POST /api/capture/sante` ([brancher-apple-sante.md](../runbooks/brancher-apple-sante.md)). Les documents médicaux vivent dans le coffre de Documents.

## Automatisations

| Automatisation            | Déclencheur → résultat                                                                                                                                                                     | Lot | État  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- | ----- |
| Rappels de prise et stock | Heure d'un créneau → notification sans nom (« Prises de 8 h : 2 à prendre »), une fois, pas après 3 h ; stock sous le seuil → tâche « Racheter » et ligne de courses, une fois par épisode | 3   | Livré |
| Courses                   | Complément NON discret en stock bas → ajouté seul à la liste de courses (un médicament ou un complément discret, jamais)                                                                   | 3   | Livré |
| Rappels de vaccin         | 30 jours avant la date d'un rappel → tâche « Rappel de vaccin à prévoir (voir Santé) »                                                                                                     | 3   | Livré |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `health_record` (Santé), sous un titre générique (« Traitement », « Problème de santé », « Vaccin », « Rendez-vous médical ») sauf un complément non discret.

## Liens avec les autres modules

Agenda (rendez-vous au titre neutre), CRM (soignants ; contacts d'urgence, lus sans que le CRM le sache), Documents (coffre), Tâches (racheter, rappels de vaccin), Cockpit (prises du jour sans nom, courses), briefing du matin (heures de prise, ajoutées par SYLAS hors de Claude), Sport (mesures d'Apple Santé ; la forme du jour n'en garde qu'un niveau et des raisons sans chiffre), Journal (habitudes cochées seules d'après la nuit, les pas, la pleine conscience).

## Notes

Zone sensible ([ADR 0024](../decisions/0024-sante-chiffree.md)) : tout le contenu est chiffré par l'application, avec un contexte propre à chaque ligne et colonne ; il faut une connexion de moins de 30 minutes pour lire le dossier, et chaque ouverture est notée à l'audit ; « C'est pris » pour un créneau marche sans reconfirmer et sans montrer un nom ; la fenêtre d'une prise ou d'un rendez-vous médical sur Aujourd'hui (plan unique 20) ne montre noms, doses, soignant et motif qu'après une reconfirmation de moins de 30 minutes, les masque à l'expiration et note chaque ouverture à l'audit ; aucune notification ne nomme un traitement ; rien n'est jamais envoyé à Claude.

## Points ouverts

- La tension artérielle et la glycémie ne sont pas encore lues dans les envois d'Apple Santé : à ajouter quand Alex les mesure.
- « Retirer » archive l'élément (contenu chiffré conservé) ; un effacement définitif viendra avec la purge générale des éléments archivés.

## Contrat du module

Détail technique : [src/domains/health/README.md](../../src/domains/health/README.md).

- **Tables** (migration 0015) : `health_treatments`, `health_intakes`, `health_conditions`, `health_practitioners`, `health_appointments`, `health_vaccines`, `shopping_list_items` ; (migration 0018) `health_metrics` ; (migration `202612201120_sante_contacts_urgence`) `health_emergency_contacts`.
- **Événements émis** : `health.intake_recorded` (statut et nombre seulement), `health.metrics_received` (nombre et sortes de mesures, jamais une valeur), `shopping.list_changed`, plus `item.*` et `link.*` du socle.
- **Événements écoutés** : aucun.
- **Écrans** : `/sante/mesures/import` (zone protégée : import d'un fichier CSV de mesures, [évolution](../evolutions/2026-12-24-j-import-de-fichier.md), **en revue** ; et tout l'historique de l'app Santé d'Apple, lu dans le navigateur depuis `export.zip`, [évolution](../evolutions/2027-01-01-d-sante-export-apple.md)), `/sante/appareils` (zone protégée : fiches d'appareils et ce qui est reçu par provenance, [évolution](../evolutions/2026-12-24-i-appareils-de-sante.md), **en revue**), `/sante` (zone protégée), `/sante/mesures` (zone protégée), `/sante/mesures/rapport` (zone protégée), `/sante/prises`, `/courses`, widgets « Prises du jour » et « À ne pas oublier » du cockpit.
- **Routes** : `/api/medical/treatments` (+ `/[id]`, `/[id]/restock`), `/api/medical/intakes`, `/api/medical/slots` (+ `/saute`, « Pas ce soir », plan unique 20), `/api/medical/conditions`, `/api/medical/vaccines`, `/api/medical/appointments`, `/api/medical/practitioners` (+ `/[id]`), `/api/medical/emergency-contacts` (+ `/[id]`, `/ordre`) ; `/api/shopping` (+ `/[id]`, `/clear`).
- **Tests** : `tests/unit/sante.test.ts`, `tests/unit/sante-urgence-36.test.ts`, `tests/integration/sante.integration.ts` (dont « rien en clair » sur toute la base), `tests/integration/sante-urgence.integration.ts`, parcours E2E « santé » et « plan 36 ».
- **Recette** : [VERIFICATION-03.md](../recette/VERIFICATION-03.md).
