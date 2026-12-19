# `src/domains/cockpit` — fenêtres d'Aujourd'hui

Pas un module : la page Aujourd'hui (`cockpit`) compose ce que les modules ont déjà. Ce dossier relit, à l'ouverture d'une fenêtre, la fiche d'un élément du fil (plan unique 18).

| Fichier     | Rôle                                                                                                                                                                                                                                                      |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fiches.ts` | Adaptateurs de lecture : rendez-vous (une date d'une série comprise ; visio et vacances, plan unique 19), tâche, mail, colis, anniversaire, voyage → `Fiche` (`src/lib/fiche.ts`). Module coupé : refus ; élément disparu : introuvable. Aucune écriture. |

- **Tables** : aucune (lecture des modules Agenda, Tâches, Mails, CRM, Voyages, Hall of Fame et Maison).
- **Événements** : aucun émis, aucun écouté.
- **Route** : `GET /api/aujourdhui/fiches/[ref]`.
- **Écrans** : la fenêtre unique (`src/components/today/fiche-dialog.tsx`), ouverte par `?fiche=<sorte>:<id>` sur Aujourd'hui (rendez-vous, tâche, mail, colis, anniversaire) et dans Voyages (voyage).
- **Limites** : les prises et la séance du jour ne se relisent pas encore (leurs fiches viennent de la ligne du fil, sans donnée de santé) ; les variantes détaillées des douze fenêtres arrivent aux étapes 19 à 22 du plan unique.
