# 2026-12-24 — I — Mails : « Annuler » ne propose plus un envoi qui a déjà échoué

## Le défaut

La barre « Action effectuée · Annuler » relit en base le dernier geste encore annulable : celui dont l'échéance
(`next_attempt_at`) est la plus lointaine. Or une opération qui **échoue chez le fournisseur** reste « en attente »
et sa prochaine tentative est repoussée de plusieurs minutes. Son échéance devenait donc la plus lointaine de
toutes : pendant ces minutes, la barre proposait ce vieux geste à la place de celui qu'Alex venait de faire, et
« Annuler » défaisait le mauvais geste (ou rien).

C'est aussi la cause la plus probable du test de bout en bout instable « sur un téléphone, les fenêtres tiennent
dans l'écran » (`v7-mails-regles.spec.ts`), qui archivait un mail, cliquait « Annuler » et retrouvait parfois le
mail toujours archivé. Le test n'échouait que dans le parcours complet, jamais seul : je n'ai pas réussi à le
faire échouer à la demande, donc ce lien reste une hypothèse.

## La correction

- `pendingUndo` ne retient que les opérations jamais tentées (`attempts = 0`).
- `undoGroup` refuse d'annuler un geste dont l'envoi a déjà été tenté (« son envoi a déjà commencé ») : il a pu
  être appliqué en partie chez le fournisseur.

Aucune migration, aucune dépendance. Fichier : `src/domains/mail/manage.ts`.

## Tests

`tests/integration/mails-gestion.integration.ts` : un envoi qui échoue n'est plus proposé, n'est plus annulable,
et le geste suivant est bien celui de la barre. Le test échoue sans la correction.
