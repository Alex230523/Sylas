# Recette du lot 09 — Maison connectée et Streameo

## 1. Vérifié automatiquement (3 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing), branche `lot-09-maison-streameo` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                                                                                                                                                                                                                        |
| Tests unitaires                           | `npm test`                                            | 31 fichiers, 321 tests réussis (17 nouveaux : appareils gardés et attributs bornés, serrure, alarme et garage refusés, gestes et paramètres vérifiés, libellés et pièces, soir, étapes et schéma du mode absence, reprise, titres, paliers, liens sûrs, direct, contrat Streameo v1, client Home Assistant sans redirection ni action rejouée, portées OAuth)                                                        |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 32 fichiers, 334 tests réussis (11 nouveaux : `maison-streameo.integration.ts` contre un faux Home Assistant et de fausses API Gmail et Outlook)                                                                                                                                                                                                                                                                     |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)             | Réussie ; 4 pages et 9 routes API ajoutées                                                                                                                                                                                                                                                                                                                                                                           |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 56 tests réussis (4 nouveaux parcours du lot 9) ; aucune violation WCAG 2.2 AA sur Maison, Réglages › Maison, Streameo, Assistant (proposition du mode absence). Relevé et corrigé : l'identifiant d'un panneau de pièce reprenait le nom de la pièce (espaces, accents), ce qui cassait son `aria-labelledby` ; le tableau des modules du cockpit ne montrait plus que les lots 0 à 2 une fois tous les lots livrés |
| Données de démonstration                  | `npm run demo:seed` ×2                                | Une maison de démonstration (11 appareils par pièce, deux scènes, Home Assistant marqué coupé) et des lectures Streameo (2 profils, 7 vidéos, 5 visionnages finis, 2 à reprendre) ; la seconde exécution ne crée rien                                                                                                                                                                                                |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Maison, Streameo, Réglages › Maison et › Streameo conformes au design HUD ; sur iPhone (Maison, Streameo), les pièces s'empilent et les boutons restent à 44 px                                                                                                                                                                                                                                                      |
| Dépendances                               | `npm audit --omit=dev`                                | Aucun paquet ajouté ; une image Docker (Home Assistant 2026.11.3)                                                                                                                                                                                                                                                                                                                                                    |
| Intégration continue (pull request n° 35) | GitHub Actions                                        | À relever sur la pull request                                                                                                                                                                                                                                                                                                                                                                                        |

Ce que les tests prouvent notamment :

- **Branchement** : un jeton refusé ou un Home Assistant éteint ne branche rien ; le bon jeton lit 14 appareils de la maison fictive, sans `person`, `device_tracker`, `camera` ni capteur technique ; le jeton est chiffré en base.
- **Gestes** : allumer, régler la luminosité, la consigne, poser une scène partent vers Home Assistant et mettent la copie à jour ; **serrure, alarme et garage sont refusés** (403), comme un paramètre hors bornes ou un appareil inconnu, sans aucun appel à Home Assistant ; l'événement dit le domaine et le geste, jamais l'appareil.
- **Copie** : la synchronisation du worker retire un appareil disparu ; un réglage n'accepte qu'une scène et une boîte connues.
- **Streameo** : un lot est reçu dans l'ordre de ses dates, un renvoi ne crée pas de doublon, une position ancienne ne recule pas la lecture, un lien hors de Streameo n'est pas gardé, un envoi hors contrat est refusé en nommant le champ ; un film fini sort de « Reprendre » et entre dans l'historique (deux fois s'il est revu, une seule fois dans « films vus ») ; au 10e film, le trophée « Cinéphile : 10 films sur Streameo », une seule fois ; récap de l'année et objectif « Films vus » comptent les films.
- **Soirée Streameo** : le soir, un film lancé pose la scène une fois (pas à la reprise après une pause), la fin pose la scène de fin ; le jour, rien ; sans scène choisie, rien.
- **Mode absence** : un voyage qui part dans 2 jours est proposé une fois ; rien n'est fait avant la validation ; après, la réponse Gmail est posée, programmée sur les dates ; Outlook (portée absente) est refusé et signalé ; la scène d'absence le premier jour et celle du retour le dernier, une seule fois chacune ; « Annuler » coupe la réponse posée ; un plan annulé est reproposé.
- **Parcours** : brancher Home Assistant depuis Réglages › Maison, la page Maison par pièce, allumer, régler, lancer une scène, épingler, serrure refusée ; scènes des règles ; jeton « Streameo », lectures envoyées, reprise et historique ; soirée ; proposition du mode absence validée dans l'Assistant, visible dans Maison, annulée ; aucune violation WCAG 2.2 AA.

## Limites de cette vérification

- **Home Assistant réel** : vérifié contre un faux serveur qui reproduit son API REST ; le vrai (2026.11.3) se branche sur le NAS (partie 2), avec de vrais appareils.
- **Gmail et Outlook réels** : la réponse automatique est vérifiée contre de fausses API ; elle se juge sur les vraies boîtes, rebranchées avec les nouvelles portées.
- **Streameo** : il n'existe pas encore ; les tests envoient ce que le contrat décrit.
- **Lumières réelles** : la soirée se juge un soir, film lancé.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 08 validées ; lot 09 déployé ([mise à jour sur le NAS](../lots/LOT-09.md#mise-à-jour-sur-le-nas)) ; worker en marche.

### Home Assistant

- [ ] Profil « maison » démarré, `trusted_proxies` posé ; `https://<SYLAS_DOMAIN>:8040` s'ouvre par Tailscale ([runbook](../runbooks/installer-home-assistant.md)).
- [ ] Compte propriétaire avec double authentification ; appareils rangés par pièce ; scènes « Soirée film », « Absence », « Retour ».
- [ ] Réglages › Maison : jeton collé, « Home Assistant … branché : N appareils lus ».
- [ ] Page Maison : les pièces justes ; allumer et tamiser une vraie lumière ; changer la consigne.
- [ ] Une serrure ou l'alarme (si présentes) : lues, sans aucun bouton.
- [ ] Le lendemain : la sauvegarde de la nuit dit « + Home Assistant ».

### Mode absence

- [ ] Applications Google et Microsoft : nouvelles portées ajoutées, boîtes reconnectées (Réglages › Mails).
- [ ] Réglages › Maison : scènes d'absence et de retour, boîtes, texte de la réponse.
- [ ] Un voyage de test qui part dans 2 jours : le matin, la proposition dans Assistant › À valider ; la valider.
- [ ] Gmail et Outlook : la réponse automatique est programmée sur les dates du voyage.
- [ ] Le premier jour : la maison passe en absence ; le dernier jour : la scène du retour.
- [ ] Annuler un mode absence : la réponse automatique est coupée dans les boîtes.

### Streameo

- [ ] Quand Streameo sait envoyer : jeton « Streameo », adresse dans Réglages › Streameo ([runbook](../runbooks/brancher-streameo.md)).
- [ ] Une vidéo regardée une minute puis mise en pause : elle est dans « Reprendre », le lien rouvre Streameo au bon endroit.
- [ ] Un soir, un film lancé : les lumières se tamisent dans la minute ; à la fin, la scène de fin (si choisie).
- [ ] Un film fini : il est dans l'historique et compte dans le Hall of Fame.

Signature d'Alex : ……………………… Date : ………………
