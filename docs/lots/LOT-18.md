# Lot 18 — IA multifournisseur et politique des données

- **Branche** : `lot-18-ia`
- **Livré le** : 17 décembre 2026, pour recette
- **Décision** : [ADR 0048](../decisions/0048-ia-multifournisseur.md)
- **Pourquoi** : pouvoir changer de fournisseur d'IA, faire tourner un modèle local pour les données privées, et choisir le modèle par usage, par confidentialité et par budget. Le Masterplan le demande au §12.

## Ce qui change pour Alex

**Rien, tant qu'il ne le décide pas.** Chaque usage garde son modèle Claude.

**Réglages › IA** gagne deux blocs :

- **Fournisseurs** : pour Claude et Ollama, activé ou non, l'adresse d'Ollama, et les **données** que chacun peut recevoir (publiques, personnelles, de tiers, finances). « Tester Ollama » liste ses modèles installés.
- **Modèle de chaque usage** : le modèle préféré et le secours de chacun des 21 usages. La colonne « Données » montre ce que chaque usage envoie.

« Derniers appels » dit chez qui chaque appel est parti. Un modèle local coûte 0 €.

Mode d'emploi : [modele-local-ollama.md](../runbooks/modele-local-ollama.md).

## Périmètre livré

| Fonction                                                                                                                                    | Où                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Interface « fournisseur » neutre (requête et réponse au format de la passerelle) ; Claude en est le premier adaptateur                      | `ProviderClient` (`src/ai/claude.ts`)                                                                       |
| Adaptateur Ollama : texte, outils et leurs résultats, sortie JSON selon un schéma, jetons ; 5 minutes par appel au plus                     | `src/ai/ollama.ts`                                                                                          |
| Politique des données : catégories par usage, catégories permises par fournisseur, « publique » seulement pour qui entraîne sur les données | `src/ai/policy.ts`                                                                                          |
| Routage en configuration : usage → préféré et secours, en base ; sans route, le modèle Claude de l'usage                                    | table `ai_routes`, `src/ai/routing.ts`                                                                      |
| Fournisseurs et leurs catégories                                                                                                            | table `ai_providers` (migration 0047)                                                                       |
| Passerelle : la politique d'abord, puis le préféré, puis le secours si le fournisseur est en panne ; journal par fournisseur                | `src/ai/gateway.ts`, colonne `ai_calls.provider`                                                            |
| Jeu de test du tri sur un autre modèle                                                                                                      | `npm run ai:eval -- --modele ollama:<nom>`                                                                  |
| Réglages › IA                                                                                                                               | `src/components/settings/ai-routing.tsx`, routes `/api/ai/fournisseurs`, `/api/ai/routes`, `/api/ai/ollama` |

## Règles

- **La politique décide de ce qui part, pas le masquage.** Le masquage (IBAN, cartes, numéros nationaux) reste appliqué partout, Ollama compris, mais ce n'est pas une anonymisation.
- **Aucun fournisseur de la route ne peut recevoir les données de l'usage ?** Rien ne part, et l'erreur dit pourquoi (« Ollama ne reçoit pas les données de tiers »).
- **Le secours** sert quand le premier fournisseur est indisponible : pas de clé, plafond atteint, réseau coupé, erreur du serveur. Il ne sert jamais après un refus du modèle : un autre modèle ne doit pas servir à contourner un refus.
- **Claude** garde sa clé, la réservation du budget avant l'appel, le cache du prompt système et la réflexion. **Ollama** ne réserve rien et ne coûte rien. Son adresse vient des réglages, ou du serveur (`SYLAS_OLLAMA_URL`, qui passe devant) ; elle est vérifiée dans les deux cas.
- **La santé** n'est pas une catégorie : elle ne part chez aucun fournisseur (ADR 0024).
- **Gemini** : son offre gratuite, qui sert à améliorer les produits de Google, n'est pas branchée. Un fournisseur de ce type ne recevrait que des données publiques, quoi qu'on coche (`trainsOnData`).
- **Changer un fournisseur ou une route** demande une connexion récente, et laisse un événement et une ligne d'audit (sans adresse ni contenu).

## Tests

- **Unitaires** (`tests/unit/ai-policy.test.ts`) :
  - catégories par usage et route par défaut ;
  - règle « entraîne sur les données » ;
  - cibles écartées et ordre gardé ;
  - lecture d'une cible ;
  - traduction vers Ollama (la réflexion ne passe pas) et réponse coupée.
- **Intégration** (`tests/integration/ai-routing.integration.ts`, faux serveurs Claude et Ollama) :
  - sans route, Claude comme avant ;
  - usage routé vers Ollama : schéma traduit, masquage appliqué, 0 €, aucune réservation, audit par fournisseur ;
  - secours quand Ollama est en panne ;
  - pas de secours après un refus ;
  - routes invalides refusées ;
  - politique des données : fournisseur sauté, ou rien ne part ;
  - Ollama éteint jamais appelé ;
  - adresse du serveur prioritaire et vérifiée ;
  - outils de l'assistant dans les deux sens.
- **Bout en bout** (`tests/e2e/lot-18.spec.ts`) :
  - Ollama branché à une adresse muette : la page s'ouvre, et le test d'Ollama dit qu'il est injoignable ;
  - données permises enregistrées ;
  - modèle d'un usage changé, puis rendu au défaut ;
  - axe.

## Limites et suite

- **Recette d'Alex** :
  - installer Ollama sur le Mac ;
  - lancer `ai:eval` sur un modèle local ;
  - router un usage peu exigeant (genres, captures) ;
  - comparer.
- **Ollama sur le NAS** : un service du profil Docker, quand le NAS sera là (lot 23).
- **Un fournisseur cloud de secours** autre que Claude (ADR 0048) : seulement après une évaluation sur le jeu de test, et avec une politique des données écrite pour lui.
