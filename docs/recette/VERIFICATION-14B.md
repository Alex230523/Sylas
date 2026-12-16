# Recette du lot 14B — Interface : menu latéral et page Aujourd'hui

## 1. Vérifié automatiquement (16 décembre 2026)

Sur la machine de développement, branche `lot-14b-interface` :

| Contrôle                                    | Commande                   | Résultat                                                                                                         |
| ------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types, tests unitaires | `npm run check`            | Aucune erreur ; 10 nouveaux tests (`today.test.ts` : moment, prochaine chose, semaine, bulles, « il y a un an ») |
| Intégration                                 | `npm run test:integration` | Vert (le nom de Parasport Manager vient de la migration `0034`)                                                  |
| Bout en bout, axe WCAG 2.2 AA               | `npm run test:e2e`         | Vert ; parcours `lot-14b.spec.ts` ; parcours des lots 0 à 8 adaptés à la nouvelle page                           |
| Captures                                    | `SYLAS_E2E_CAPTURES=…`     | Matin, journée, soir, Réglages › Système, concentration, iPhone ; comparées aux maquettes                        |
| Dépendances                                 | —                          | Aucune nouvelle dépendance                                                                                       |

Ce que les tests prouvent :

- **Menu** : les sections se déplient en place, Échap replie et rend le focus, la section de la page reste ouverte, le module courant est désigné, ses pages sont en onglets.
- **Aujourd'hui** : le bloc du haut suit le moment (briefing le matin, bilan le soir) ; une ligne du fil ouvre une fenêtre de détail, fermée par Échap avec retour du focus ; la semaine écrit « Conflit : A / B » ; la casquette « Prêt » cache Tigerstorm ; la carte du projet Prêt a sa bulle rouge ; le mode concentration démarre et coche la tâche.
- **Réglages › Système** : les six panneaux qui occupaient l'accueil y sont, joignables par « Base en ligne » au pied du menu.

## Limites de cette vérification

- Données de test et de démonstration seulement : rien n'a été regardé avec les vrais agendas, mails et tâches d'Alex.
- axe ne remplace pas un essai avec VoiceOver, ni un vrai iPhone.

## 2. À vérifier par Alex

- [ ] Mettre à jour SYLAS sur le Mac ([mises-a-jour.md](../runbooks/mises-a-jour.md)) : la migration `0034` change les couleurs des casquettes et renomme Parasport Manager (une couleur déjà changée à la main n'est pas touchée).
- [ ] Le menu latéral reste en place en faisant défiler une longue page ; sur l'iPhone, il se range derrière « Menu ».
- [ ] Le matin, le briefing et la météo ; la journée, « En ce moment » ; le soir, le bilan et demain. Le moment proposé correspond à l'heure.
- [ ] Le bandeau « Prochaine chose » montre le bon rendez-vous, et son compte à rebours avance.
- [ ] Une ligne du fil ouvre sa fenêtre ; « En concentration » ouvre le minuteur ; « Terminé » coche la tâche.
- [ ] Filtre par casquette : Tigerstorm, Prêt, Parasport Manager ne montrent que leurs choses.
- [ ] La semaine signale un vrai conflit de l'agenda Apple, et une journée chargée.
- [ ] Les bulles des projets disent vrai (rouge = aujourd'hui ou en retard, jaune = plus tard, bleu = rendez-vous de la semaine, vert = rien).
- [ ] Réglages › Système : tout est vert.

### Fenêtres (deuxième pull request)

- [ ] La carte Tigerstorm s'ouvre en fenêtre ; Échap ou « Fermer » la referme ; le bouton « précédent » aussi.
- [ ] Noter une vraie journée de coach : le montant proposé est le plafond journalier (44,02 € en 2026) ; le total, le reste et les journées possibles sont justes.
- [ ] Vérifier les plafonds 2026 contre ta fiche de paie ou ton secrétariat social (coach : 3 233,91 € ; travailleur social : 7 000 €).
- [ ] Ajouter un vrai sponsor et un vrai subside ; un clic sur la ligne montre conditions, dates et fiche contact.
- [ ] Prêt : noter un versement ; le précompte proposé (15 % droits d'auteur, 30 % dividende) correspond à ce que la société a retenu.
- [ ] Faire relire les repères fiscaux par ton comptable avant de t'en servir.
- [ ] Historique des habitudes : 14 jours, mois, année.

Signature : ☐ Alex, le ……
