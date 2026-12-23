# Cockpit — page « Aujourd'hui »

| Lot                | Difficulté | Urgence | État                                   | Identifiant |
| ------------------ | ---------- | ------- | -------------------------------------- | ----------- |
| 1, puis chaque lot | 2/5        | 5/5     | Livré, en recette (lots 01, 02 et 14B) | `cockpit`   |

L'écran d'accueil. Depuis le lot 14B, il s'appelle « Aujourd'hui » et s'organise par moment de la journée plutôt qu'en salle de contrôle : la prochaine chose en haut, le bloc du moment, le fil de la journée, ce qui attend une réponse, puis la semaine, les finances, les projets et le Hall of Fame ([LOT-14B.md](../lots/LOT-14B.md)).

## Fonctionnalités

- Agenda du jour et de la semaine. — **Livré** (lot 1).
- Trois priorités du jour. — **Livré** (lot 1 : les trois tâches actives les plus urgentes).
- Capture rapide. — **Livré** (lot 1 : une phrase devient une tâche « à trier »).
- Mails à traiter. — **Livré** (lot 2 : les quatre plus urgents, et les colis attendus).
- Prises du jour (santé). — **Livré** (lot 3, dans le fil depuis le lot 14B).
- Séance prévue (sport). — **Livré** (lot 5, bloc « Santé et sport » depuis le lot 14B).
- Météo. — **Livré** (lot 2 : Open-Meteo, dans le panneau du briefing).
- Briefing du matin, propositions à valider, méga hub. — **Livré** (lot 2).
- Objectifs.
- Citation du jour. — **Livré** (lot 7, près de la météo depuis le lot 14B).
- Hall of Fame tout en bas. — **Livré** (lot 6 ; « il y a un an » au lot 14B).
- Moments de la journée, prochaine chose, filtre par casquette, semaine avec conflits, projets à bulles, qui attend quoi, mode concentration. — **Livré** (lot 14B).
- Fenêtres des habitudes et des projets (Tigerstorm : défraiements, sponsors, subsides ; Prêt : versements et repères fiscaux ; chiffres du méga hub sur 7 jours, 1 mois, 1 an). — **Livré** (lot 14B, suite).
- Finitions d'après la maquette du 15 décembre : itinéraire et mode concentration dans le bandeau, finances du mois (entrées, sorties, dépenses par catégorie), séances des huit dernières semaines, légende et proposition pour un conflit de la semaine, tâches en colonnes sur toute la largeur, Homestead retiré des Projets, vues Séances / Course / Forme par semaine, mois ou année, aujourd'hui marqué en bleu dans la semaine, effets légers (survol, confettis, envoi). — **Livré** (finitions du lot 14B).
- Retours d'Alex du 17 décembre : « Qui attend quoi » toujours affiché, en deux groupes comme la maquette (« On t'attend » : les mails qui demandent une réponse, avec leur âge et « Répondre » ; « Tu attends » : les tâches en attente, avec « Relancer »), et un état vide qui dit comment s'en servir ; bloc Finances affiché même sans budget, avec le chemin pour brancher Actual ; une couleur par sorte de nouvelle dans « Aujourd'hui, à savoir » ; toute la carte d'un projet est cliquable (Aujourd'hui et Projets) et ouvre sa fenêtre. — **Livré**.
- Plan unique du 18 décembre, étape 01 : Couple, Famille, Amis, Foyer et Vacances sont des catégories du calendrier, jamais des cartes projet (Aujourd'hui, Projets, compteur, choix du projet d'une application, fenêtre /projets/[id]) ; règle unique `src/lib/contexts/projects.ts`, par identifiant ; un ancien lien mène à l'espace de la catégorie ([suivi](../PLAN-UNIQUE.md)). — **En revue**.
- Plan unique, étape 18 : une seule fenêtre pour les lignes du fil (maquette M6) — badge, croix, titre, date, détails en deux colonnes, « Lié dans SYLAS », deux actions ; ouverte par l'adresse (`?fiche=…` : lien direct, « précédent », ouverture enchaînée), relue à l'ouverture par `GET /api/aujourdhui/fiches/[ref]` (droits du module, introuvable, erreur et « Réessayer »). — **En revue**.
- Plan unique, étape 19 : fenêtres « Visio » (lien vérifié, invités, ordre du jour, rappel ; Rejoindre ; Préparer avec l'Assistant, question prête à relire), « Anniversaire » depuis « À savoir » (brouillon à copier, rappel en tâche) et « Voyage » dans Vacances (trajet à l'heure de chaque pays, mode absence lu sans rien commander) ; un créneau de vacances reste en lecture sur Aujourd'hui. — **En revue**.
- Plan unique, étape 20 : fenêtres « Séance » (exercices, la dernière fois, forme du jour, version allégée ; Démarrer, omis si la séance est faite), « Rendez-vous médical » (adresse, météo, soignant, motif, points à aborder ; Itinéraire, Déplacer) et « Prise » (créneau exact, dose, consigne, stock, suivi sur 14 jours ; C'est pris, Pas ce soir, sans double prise) ; le détail médical se masque hors de la reconfirmation de 30 minutes, avec « Déverrouiller ». — **En revue**.
- Plan unique, étape 21 : fenêtres « Colis » (créneau au jour près, contenu et prix d'une commande Amazon importée, transporteur, suivi, délai de retour, mails de commande ; Suivre le colis, Marquer reçu, une seule fois ; un colis sans suivi garde Marquer reçu), « Échéance » d'une facture (date limite, montant, tiers, compte, communication structurée, budget restant de la casquette, sortie retrouvée en banque ; Marquer payée, statut local sans virement ni transaction ; Copier la communication) et « Projet » (dossier, date de dépôt, tâches restantes, montant demandé, annexes ; Commencer la bonne tâche en concentration, Reporter à une date choisie) ; ouvertes aussi depuis « À savoir », les listes de mails et de colis et la liste des projets. — **En revue**.
- Plan unique, étape 22 : fenêtres « Tâche » (échéance, montant de la facture d'origine, contexte, origine, répétition ; Marquer faite, Reporter à demain — une tâche répétée ne déplace que cette fois), « Mail » (priorité, résumé, pièce jointe et sa disponibilité, échéance, réponse prête ; projet, tâche liée créée une seule fois ; Relire la réponse, Ouvrir le mail, aucun envoi) et « À valider » (le lot de catégories proposées par Claude : provenance, heure, volume, sûres et à regarder, catégories, coût IA ; Tout valider après le périmètre, Voir une par une, Réessayer les seuls échecs) ; ouvertes aussi depuis « Qui attend quoi », la carte « À valider », Finances et les listes de mails. — **En revue**.
- Plan unique, étape 24 : le mode concentration lit son minuteur depuis une séance enregistrée (échéance absolue : onglet caché, veille et rechargement ne le faussent pas) ; pause, reprise et « + 10 min » ; à zéro, rien n'est coché ; « Terminé » coche la tâche une seule fois, « Arrêter la séance » clôt sans cocher. Badge casquette · projet et date de dépôt du dossier, heure de fin en haut, départ (train réel) en bas à gauche, ce qui est arrivé pendant la séance distinct du total en bas à droite. Pendant la séance, les notifications poussées non critiques sont retenues puis annoncées d'un seul message à la fin, et l'écran ne le dit que si un téléphone peut sonner. — **En revue**.
- Plan unique, étape 11 : Tâches en trois groupes (en retard, aujourd'hui, en attente d'une réponse) et « À venir » replié ; « Qui attend quoi » et « À savoir » en rangées compactes (puce typée, titre, source, âge, action) ; chaque ligne mène à sa source (fiche, colis, document, objet prêté, budget, plafond) ; relance préparée, jamais envoyée ; compteurs d'À valider et des mails ; une remarque de SYLAS s'accepte ou s'écarte pour la journée (`cockpit.remark.dismiss`) ([suivi](../PLAN-UNIQUE.md)). — **En revue**.
- Plan unique, étape 12 : « Santé et sport » s'ouvre sur **Santé générale** — VO2 max, sommeil, pouls au repos, variabilité, pas et poids en 3 × 2 (valeur, unité, petite courbe, évolution par semaine, mois ou année), lues et envoyées au navigateur seulement après le contrôle serveur de la reconfirmation ; sinon un résumé protégé et « Déverrouiller » ; Séances, Course et Forme gardées ([suivi](../PLAN-UNIQUE.md)). — **En revue**.
- Plan unique, étape 27 : bloc Finances dans l'ordre M1 — solde (neutre), entrées du mois (vert), sorties du mois (ambre), prévu à la fin du mois (bleu), chacun dit réel, prévu ou mêlé — à partir de la prévision commune (étape 25) : mêmes montants que la page Finances au même jour et pour le même périmètre ; à gauche les dépenses par catégorie en barres de couleur (la couleur suit la catégorie), à droite les cinq prochains mouvements datés et signés et l'accès bancaire à renouveler (30 jours avant la fin, ou dès que la banque le demande). Le bloc suit le filtre par casquette (un bloc par périmètre ; une casquette sans budget le dit) ; « reste du mois », « à classer » et l'encart « Brancher » gardés ; états première lecture, budget en panne et lecture impossible. — **Fait** (#152).
- Communication V7, étape 10B (23/12/2026) : « À traiter » réunit mails, messages et relances, une ligne par échange avec ses motifs. — **Livré** ([note](../evolutions/2026-12-23-f-v7-transformer-a-traiter.md)).
- Orbe SYLAS (état de l'assistant). — **Livré** (lot 2 : l'orbe du chat suit l'écoute, la réflexion et la parole).

## Données et connecteurs

Tous les modules.

## Automatisations

| Automatisation    | Déclencheur → résultat                                                                                      | Lot | État                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------- | --- | ----------------------------------------------- |
| Briefing du matin | 6 h 30 → notification et cockpit : agenda, 3 priorités, mails urgents, prises du jour, séance prévue, météo | 2   | Livré (prises du jour : lot 3 ; séance : lot 5) |

## Liens avec les autres modules

Lit tous les modules ; ne stocke rien en propre (sauf la mise en page des widgets).

## Notes

La version 0 livrée au lot 00 n'affiche que des données réelles du socle : santé du système, notifications, journal, contextes, sécurité, feuille de route, connecteurs. Le lot 1 ajoute en tête « Aujourd'hui » (événements du jour), « Trois priorités », « Capture rapide » et « Semaine » (sept jours, couleurs des contextes) ; chaque widget disparaît si son module est coupé. Le lot 2 ajoute « Briefing du matin » (avec la météo et « Écouter »), « À valider » (propositions de l'IA), « Mails à traiter », « Colis » et « Méga hub ». Le lot 5 ajoute « Sport » (séance du jour, version allégée, arrivée à confirmer) et « Journal du jour » (habitudes à cocher, journal écrit ou à écrire) ; le panneau des événements de SYLAS s'appelle « Événements » et mène à Réglages › Journaux. Toujours aucune donnée inventée : un widget vide le dit. Le lot 14B déplace les panneaux de la machine (système, événements, contextes, sécurité, feuille de route, connecteurs) dans Réglages › Système et remplace la barre de navigation par un menu latéral.

## Points ouverts

- Retours d'Alex sur la page Aujourd'hui construite (lot 14B), puis la version iPhone.

## Contrat du module

- **Tables** : aucune (le cockpit lit les autres modules par leurs fonctions publiques) ; le mode concentration écrit `focus_sessions` (module Tâches, migration 0066).
- **Écran** : `/` (`src/app/(owner)/page.tsx`, composants dans `src/components/today/`, calculs purs dans `src/lib/today.ts`), deux colonnes sur grand écran, une sur iPhone ; `/reglages/systeme` ; `/concentration`.
- **Tests** : parcours E2E (cockpit après l'installation ; cockpit du lot 2 avec briefing, météo, mails, colis et méga hub ; axe WCAG 2.2 AA), captures d'écran avec `SYLAS_E2E_CAPTURES`.
- **Recette** : [VERIFICATION-01.md](../recette/VERIFICATION-01.md), [VERIFICATION-02.md](../recette/VERIFICATION-02.md), [VERIFICATION-14B.md](../recette/VERIFICATION-14B.md).
