# 2026-12-21 — H — Communication V7, étape 05B : gérer ses mails, annuler pendant 20 secondes

Deuxième partie de l'étape 05 du chantier [Communication V7](../communication/README.md) (M6, M7), après 05A
(trois colonnes, lecture synchronisée). Les Messages (05C) et le résumé (05D) suivent.

## Ce qui change pour Alex

- **Sélection** : une case par conversation ; Maj pour une plage, Cmd ou Ctrl sur la ligne pour en ajouter une sans
  l'ouvrir, Échap pour tout désélectionner. La barre dit combien de conversations sont visées (parmi les lignes
  visibles) et propose Marquer lu, Marquer non lu, Important, Archiver, Corbeille (ou Restaurer), Mettre en
  attente.
- **Menu** sur une conversation : clic droit, « … », Maj+F10 ou appui long. Il vise la ligne pointée — ou toute la
  sélection, en le disant — sans l'ouvrir ni la marquer lue. Flèches, Début, Fin et Échap au clavier.
- **Annuler** : chaque geste (archiver, corbeille, restaurer, lu, non lu, Important, mise en attente) est fait dans
  SYLAS tout de suite et ne part chez Gmail ou Outlook qu'après 20 secondes. « Annuler » reste proposé pendant ce
  temps, même après un rechargement. Passé ce délai, rien n'est promis.
- **Corbeille** : depuis le survol, le menu ou la sélection ; « Restaurer » depuis la Corbeille. Jamais de
  suppression définitive.
- **Mettre en attente** : Ce soir, Demain, Ce week-end, Semaine prochaine ou un autre moment, avec l'instant exact
  avant de valider (heure de Bruxelles, jamais dans le passé). La conversation quitte la boîte de réception, reste
  dans « En attente » et la recherche, puis revient une fois. Une nouvelle réponse la fait revenir aussitôt.
- Un fil de plus de 100 messages dit combien de messages anciens ne sont pas affichés.

## Technique

- Migration `202612211701_mails_gestion_annulation.sql` (additive) : opérations `trash` et `untrash` ; `undo_group`
  et `previous_folder` sur la boîte d'envoi ; table `mail_snoozes` (compte + fil, instant, groupe d'annulation).
- `src/domains/mail/manage.ts` (gestes groupés, annulation, mise en attente), `snooze.ts` (choix à Bruxelles, pur),
  `reading.ts` (marques différées dans un groupe), `mailbox.ts` (une relève ne fait pas régresser un dossier en
  attente), `conversations.ts` (vue « En attente », retour signalé, 100 derniers messages et lacune). Connecteurs :
  Gmail `trash` / `untrash`, Outlook déplacement vers « Éléments supprimés » et retour dans la boîte.
- Actions `mail.manage`, `mail.undo`, `mail.snooze`, interdites aux agents ; routes `/api/mails/gerer`,
  `/api/mails/annuler`, `/api/mails/attente`. Audit `mail.trash_requested` (nombre seulement).
- Tests : `mails-gestion.integration.ts` (7, horloge simulée à 19 s et après l'échéance), `mails-conversations.test.ts`
  (7), `v7-mails-gestion.spec.ts` (5).

## Ce qui reste

- Sélectionner « tous les résultats » au-delà des lignes visibles ; échecs partiels détaillés par compte à l'écran.
- Menu complet : Répondre, Transférer, Transformer en…, Se désabonner, Spam, Bloquer (étapes 07 et 10).
- Charger à la demande les messages d'un fil au-delà des 100 derniers.
- Non vérifié : un vrai compte Gmail ou Outlook (corbeille et restauration éprouvées sur un faux fournisseur).
