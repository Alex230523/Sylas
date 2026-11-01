# Assistant SYLAS

| Lot                | Difficulté | Urgence | État    | Identifiant |
| ------------------ | ---------- | ------- | ------- | ----------- |
| 2, puis chaque lot | 4/5        | 4/5     | À venir | `assistant` |

SYLAS incarné : l'orbe qui respire, écoute et répond à voix haute.

## Fonctionnalités

- Orbe et voix : Alex parle, SYLAS répond à voix haute.
- Chat dans l'application ; Claude utilise les fonctions de SYLAS comme outils.
- Briefing du matin, revue du dimanche.
- Questions sur la vie d'Alex (« qu'ai-je promis à qui cette semaine ? »).
- Actions en langage naturel, toujours validées par Alex.
- « Dis Siri, SYLAS » (Raccourci) ; plus tard un micro Home Assistant avec le mot « SYLAS ».

## Données et connecteurs

Claude (Haiku pour le tri, Sonnet pour le briefing, l'assistant et les revues, Opus pour les gros travaux ponctuels), reconnaissance et synthèse vocales, tous les modules.

## Automatisations

| Automatisation    | Déclencheur → résultat                                                                                                                 | Lot |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Briefing du matin | 6 h 30 → notification et cockpit                                                                                                       | 2   |
| Revue du dimanche | Dimanche 18 h → bilan : fait et en retard, mails en attente, dépenses de la semaine, charge d'entraînement, échéances business à venir | 2   |

## Liens avec les autres modules

Tous les modules.

## Notes

Chaque appel à Claude et chaque action sont inscrits au journal d'audit. Un jeu de test d'une centaine de mails déjà classés valide tout changement de prompt ou de modèle (`src/ai`). Accès depuis Claude Desktop / Claude Code par un serveur MCP local à travers Tailscale (`mcp/`).

## Points ouverts

- Plafond de dépense mensuel sur la clé API (5 à 6 $ par mois estimés).

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
