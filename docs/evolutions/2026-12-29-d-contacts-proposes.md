# Contacts : les fiches proposées

- **Date** : 29 décembre 2026
- **Branche** : `claude/contacts-proposes`, partie de `main` à `3fe70424`
- **Demande d'Alex** : « Essaye de pré-créer les contacts au vu de mails et conversations. » Réponse à la question posée : « une liste à valider ».

## Ce qui change

- Page `/contacts/proposes`, annoncée sur Contacts par « Fiches proposées (N) » quand il y en a.
- Est proposée : une adresse qui a écrit à Alex **et** à qui il a écrit ; une conversation directe où chacun a écrit. Sur deux ans, 60 au plus de chaque, des plus fréquentes aux plus rares.
- N'est pas proposé : un envoi en nombre, une liste, une adresse automatique (`no-reply`, `info`, `support`…), une adresse d'Alex, une adresse déjà dans une fiche, un groupe, un fil exclu ou privé, ce qu'Alex a écarté.
- Trois gestes : cocher puis « Créer » (nom corrigible, iCloud au choix), « Relier à cette fiche » quand une fiche porte déjà ce nom, « Écarter ».
- Rien n'est coché d'office. Une ligne sans nom ne se coche pas : SYLAS n'invente pas un nom à partir d'une adresse ou d'un numéro.

## Comment c'est fait

- `src/domains/crm/proposals.ts` : la liste se recalcule à chaque ouverture, rien n'est stocké. `proposals-format.ts` (pur) : découpe du nom, adresses automatiques, clé d'une proposition.
- Migration `202612292113_contacts_proposes` : `crm_proposal_dismissals` (ce qu'Alex a écarté).
- Actions `crm.proposals.accept`, `.attach`, `.dismiss` : sur validation pour un agent. Événement `crm.proposals_decided` : trois nombres.
- Créer un lot est tout ou rien : une proposition qui n'est plus valable annule le lot et le dit.

## Tests

- Unitaire : `tests/unit/contacts-proposes.test.ts` (7).
- Intégration : `tests/integration/contacts-proposes.integration.ts` (15).
- Bout en bout : `tests/e2e/contacts-proposes.spec.ts` (5), axe compris, et la largeur d'un téléphone.

## Limites

- Le rapprochement avec une fiche existante se fait sur le nom complet seulement (sans accents, casse ni ordre) ; un prénom seul n'est pas un indice.
- Slack : une conversation directe n'est proposée que si elle est un fil direct sans fiche ; l'adresse mail Slack de la personne n'est pas lue.
- Les contacts Apple ne sont pas relus ici : ils arrivent déjà par iCloud (Réglages › Connecteurs).
