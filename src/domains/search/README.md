# `src/domains/search` — recherche universelle (Communication V7, 12.3 et C3)

Une seule recherche pour les Mails, les Messages, les Contacts et les Documents, et pour « Poser la question » de
l'annuaire. Une question en français devient une recherche structurée (des filtres visibles et modifiables), puis
seule cette recherche s'exécute. Sans IA, en lecture seule : aucune question ne modifie ni n'envoie quoi que ce soit.

| Fichier         | Rôle                                                                                                                                                                                                                                                                                                                                              | Pur |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| `interpret.ts`  | La question → un plan : sources, période (en jours de Bruxelles), montant, factures ou réunions, état de réponse, « le dernier », projet existant, questions du carnet (croisés à un lieu, langue, organismes liés à plusieurs projets, qui peut présenter), mots ; filtres affichés (`chips`) ; plan modifié relu comme une donnée (`parsePlan`) | oui |
| `universal.ts`  | Le moteur : une fonction par source, droits (module coupé, conversation exclue ou privée, papiers d'identité et de santé), état de chaque source (`ok`, `partial`, `unavailable`, `off`), résultats incertains à part, phrase de réponse                                                                                                          | non |
| `files.ts`      | Recherche de fichiers (12B) : pièces des mails, des messages et documents ; filtres, un groupe par fichier avec toutes ses sources                                                                                                                                                                                                                | non |
| `file-kinds.ts` | Genre d'un fichier et clé « même nom, même taille »                                                                                                                                                                                                                                                                                               | oui |

## Règles

- Une absence n'est pas une preuve : chaque source dit si elle a tout lu. « Aucun résultat » n'apparaît que si tout a
  été lu ; sinon « impossible de vérifier » ou « vérification partielle », avec la raison.
- Ce qui est interdit (conversation exclue ou privée, document d'identité ou de santé, module coupé) n'entre ni dans
  les résultats ni dans les compteurs.
- Les messages sont chiffrés : ils sont lus en mémoire, sur les 3 000 plus récents, et l'écran le dit.
- Un montant vient des mêmes règles que la fiche d'une facture (`findAmountDue`) ; sans montant lisible, le résultat
  est montré « à vérifier » et n'est jamais compté.
- Fichiers : mêmes droits, plus l'indésirable, la corbeille, les brouillons et les images insérées dans un mail, écartés. Au plus
  5 000 pièces récentes par source ; la page le dit quand la limite est atteinte. Deux fichiers ne sont réunis que sur le même
  nom **et** la même taille : c'est un rapprochement d'affichage, jamais une preuve. Le vrai double se vérifie sur les octets, au
  moment de ranger (`src/domains/messages/media-filing.ts`). Le contenu des pièces n'est pas lu.
- Le plan exécuté est celui que l'écran montre : retirer ou changer un filtre relance la même recherche structurée.
