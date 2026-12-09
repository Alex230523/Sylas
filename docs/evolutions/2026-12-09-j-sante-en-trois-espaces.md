# 2026-12-09 — J — Santé en trois espaces : tableau de bord, dossier médical, génome

Module : [Santé](../cahier-des-charges/sante.md). Décision : [ADR 0024](../decisions/0024-sante-chiffree.md) (inchangée : tout est chiffré).

## Périmètre

Demande d'Alex : séparer la santé perso (historique des prises de sang et des médecins), un tableau de bord général (infos de base, vaccins, sport) et un espace génome, dont seule la base est faite pour l'instant.

## Ce qui a changé

- **Tableau de bord** (`/sante`) : fiche de base (groupe sanguin, allergies, contacts d'urgence, médecin traitant, mutuelle, don d'organes, taille), vaccins et rappels des 90 prochains jours, rendez-vous et traitements à venir, dernière prise de sang (valeurs hors norme), sport (séances sur 30 jours, minutes par semaine en barres), mesures (sommeil et poids en courbes).
- **Dossier médical** (`/sante/dossier`, l'ancienne page `/sante`) : consultations et leur historique, prises de sang (ajout par copier-coller du compte rendu, tableau des valeurs avec repère « bas » / « haut », une courbe par analyse mesurée deux fois ou plus avec la zone normale en fond), problèmes de santé, soignants, traitements, prises des 14 derniers jours.
- **Génome** (`/sante/genome`) : envoi du fichier brut (23andMe, AncestryDNA, MyHeritage, FamilyTreeDNA, 40 Mo au plus), gardé réduit à « rsid génotype », compressé et chiffré ; marqueurs suivis avec leur génotype. SYLAS n'interprète rien.
- **Cœur** : `dossier.ts`, `lab-format.ts` et `genome-format.ts` (purs) dans `src/domains/health/` ; routes `PUT /api/medical/profile`, `POST /api/medical/lab-reports`, `DELETE /api/medical/lab-reports/:id`, `POST|DELETE /api/medical/genome`, `POST /api/medical/genome/markers`, `DELETE /api/medical/genome/markers/:id`, toutes en connexion récente.
- **Données** : migration `0030_sante_dossier_et_genome` (fiche, prises de sang et leurs valeurs, génome, marqueurs), tout chiffré avec un contexte propre à la ligne.
- **Graphiques** : `TrendChart` accepte une valeur quelconque avec son unité et une zone normale ; nouveau `BarChart` (totaux par semaine), en HTML pour que le texte garde sa taille sur téléphone.
- **Journal** : événement `health.record_changed` (partie et geste, jamais le contenu) ; audit `health.genome_uploaded`, `health.genome_deleted`.

## Tests

- Unitaires (`sante-dossier.test.ts`) : lecture d'un compte rendu collé, repères, séries par analyse ; lecture des fichiers bruts des trois formats, génotype d'un rsid.
- Intégration (`sante-dossier.integration.ts`) : fiche, prises de sang (ordre, retrait, chiffré lié à sa ligne), génome et marqueurs (génotype relu à chaque fichier, effacement), rien en clair dans la base, le journal ni l'audit.
- Bout en bout (`lot-03.spec.ts`) : fiche enregistrée, deux prises de sang collées et leur courbe, valeur basse au tableau de bord, génome fictif et marqueur suivi ; axe passe sur chaque page.

## Reste à faire

- Génome : ce qu'Alex voudra en faire (listes de marqueurs, liens vers des sources), à voir avec lui.
- Lire un compte rendu de laboratoire en PDF : pour l'instant, on colle le texte.
