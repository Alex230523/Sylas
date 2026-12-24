# 2026-12-24 — B — Communication V7, étape 11A : classer, bloquer, se désabonner, spam

Première partie du reste à faire de la [recette V7](../communication/RECETTE.md) (M5, M6).

## Ce qui change pour Alex

- **Classer…** : ce fil, cette adresse ou tout le domaine, vers un projet existant ou une des 22 catégories. La fenêtre dit
  d'où vient le classement actuel, combien de mails déjà là changeront et combien gardent un choix plus précis. Un choix fait
  à la main n'est jamais touché. « Annuler ce classement » rend à chaque mail ce qu'il avait.
- **Signaler comme spam** et **Ce n'est pas du spam** : annulables 20 secondes. Gmail l'apprend ; Outlook range seulement le
  mail dans « Courrier indésirable », ce n'est pas un signalement à Microsoft.
- **Bloquer…** une adresse ou un domaine : ses prochains mails vont dans les Indésirables dès leur arrivée, sans tri ni
  notification. Rien n'est supprimé. Refusé pour ses propres adresses et pour un domaine partagé (gmail.com, skynet.be…).
- **Se désabonner…** : le domaine de la page se voit avant de l'ouvrir, ou SYLAS prépare un mail qu'Alex envoie. La date est
  notée ; si des mails arrivent encore après deux jours, la fenêtre le dit.
- **Tous les résultats** : après « Tout sélectionner », le même geste vaut pour toute la vue ou la recherche (500 au plus).
- Réglages › Mails liste les règles et les expéditeurs bloqués. Sur téléphone, « Annuler » n'est plus caché par la barre du bas.
- **Messages** (défaut trouvé par la CI) : cliquer « Envoyer » enregistrait aussi le brouillon ; arrivé après l'envoi, il faisait revenir un
  texte déjà parti. L'envoi attend maintenant cet enregistrement.

## Technique

- Migration `202612240800_mails_regles_expediteurs.sql` (additive) : opérations `spam` et `unspam` ; `mail_blocked_senders`,
  `mail_unsubscribes`, `mail_rules`, `mail_context_runs`, `mail_context_run_items` ; `mail_categories.rule_id`.
- Relier un expéditeur à une casquette (17/12) ne repasse plus sur un mail corrigé à la main ni sur un fil rangé à part.
- Actions `mail.manage_results`, `mail.sender.block`, `mail.sender.unblock`, `mail.unsubscribe.start`, `mail.rule.apply`,
  `mail.rule.undo`, `mail.rule.remove`, toutes interdites aux agents.
- Tests : `mail-unsubscribe.test.ts` (4), `mail-spam-remote.test.ts` (2), `mails-regles.integration.ts` (12), `v7-mails-regles.spec.ts` (6).

## Ce qui reste

- Le blocage vit dans SYLAS : si SYLAS est arrêté, le mail reste dans la boîte du fournisseur jusqu'à la relève suivante.
- Suggestions « Important » : livrées ensuite, [étape 11B](2026-12-24-c-v7-mails-important.md).
- Non vérifié : un vrai compte Gmail ou Outlook ; une vraie page de désabonnement.
