# 2026-12-23 — G — Communication V7, étape 10C : relations, cadeaux, changements, préparer un rendez-vous (C12)

Suite de 10B ([note F](2026-12-23-f-v7-transformer-a-traiter.md)). Écrans aux jetons du [style Givre](../decisions/0057-style-givre.md).

## Ce qui change pour Alex

- **Contacts › Relations à entretenir** : SYLAS propose un rythme avec son motif, inactif tant qu'Alex ne l'active pas. On choisit
  ce qui remet le compteur à zéro ; on reporte, suspend, reprend ou désactive. Les échues sont dans Aujourd'hui › À traiter.
  Si une réponse par mail est déjà attendue, sa relance suffit.
- **Cadeaux** (fiche › Relation) : idées de la fiche reprises d'un clic, budget, acheté ou offert, cadeau collectif et
  contributions, délai de rappel par personne. Une dépense de Finances se relie. Une contribution privée n'est jamais dans le
  récapitulatif à partager.
- **Changements** (fiche › Activité) : postes, fonctions associatives, employeurs, diplômes, coordonnées ; date du fait, date où
  SYLAS l'a appris, source, avant et après, correction. D'une adresse, on garde seulement qu'elle a changé.
- **Préparer** (rendez-vous, fenêtre d'Aujourd'hui, notification une heure avant) : personnes et réponse, dernière rencontre,
  échanges utiles avec leur source, engagements des deux côtés, tâches, documents, objectif privé, ce qui manque.

## Technique

- Migration additive `202612231708_contacts_relations_cadeaux.sql` : `crm_person_reminders`, `crm_gifts`,
  `crm_gift_contributions`, `calendar_preparations` ; `crm_field_changes` accepte plus de champs et de sources.
- L'échéance se lit dans les échanges, messages et rencontres eux-mêmes (`crm/touch.ts`), au même endroit pour l'annuaire, les
  listes, les rappels et Aujourd'hui.
- Onze actions (`src/actions/relations.ts`), toutes interdites à une IA. Événements : le geste, jamais un nom, un montant ou une valeur.
- `/contacts/:id?rendez-vous=…` (anciennes notifications) mène à la page de préparation.
- Tests : `crm-touch.test.ts`, `contacts-relations.integration.ts`, `v7-relations.spec.ts`. Adaptés : `crm.integration.ts`
  (échanges vieillis, lien de la notification), `fiches.integration.ts` (bouton Préparer).
- Corrigé en chemin : 22 zones de texte sans style, blanches ou grises dans le thème sombre.

## Limites

- L'historique des changements commence à la mise en service ; le passé se note à la main.
- Rythme proposé d'après les échanges connus : un appel non noté n'y est pas.
- Les contributions sont notées à la main : aucun virement n'est rapproché.
- Un document au titre chiffré n'est pas cité dans la préparation. Aucune IA n'y participe.

## Ce qui reste (étape 10)

- 10D : recette complète, matrice des résultats, captures, limites par source.
