# 2027-01-01 — E — Réglages, étape 4 : la page Messages en quatre étages

Règle 7 des Réglages : toute page suit quatre étages, dans l'ordre — État, Branchements, Comportement, Avancé. Messages est la première (onze panneaux, la plus longue). Accord d'Alex le 01/01/2027, avec la consigne de ne retirer aucune fonctionnalité.

## Ce qui change pour Alex

Les onze panneaux sont les mêmes ; seul leur ordre change, sous quatre titres :

1. **État** : État des plateformes.
2. **Branchements** : Slack, Relève automatique (Beeper sur le Mac), Partager un message à la main, Transcription des vocaux, Traduction.
3. **Comportement** : Alertes, Règles d'alerte, Périodes de tranquillité, Gestes.
4. **Avancé**, replié : Conversations relevées (exclure une conversation, mode privé). Un appui le déplie ; un lien qui vise ce panneau (`/reglages/messages#conversations`) le déplie tout seul.

## Ce qui ne change pas

Aucun panneau retiré, aucun réglage modifié, aucune adresse ni ancre changée (`#releve`, `#vocaux`… marchent comme avant). Aucune donnée touchée, aucune migration.

## Pour les pages suivantes

`src/components/settings/stages.tsx` : `SettingsStage` (un étage titré) et `SettingsAdvanced` (l'étage replié, avec `open` quand il a quelque chose à signaler). Système et Mails suivront de la même façon.
