# 2026-12-22 — C — Communication V7, étape 07B (seconde partie) : réponses, transferts et contrôles avant envoi (M11)

Suite de l'étape 07 du chantier [Communication V7](../communication/README.md), après la fenêtre et le bouton (07A) et
l'éditeur enrichi (07B, première partie). Les réponses et les transferts passent dans la même fenêtre de rédaction ;
les contrôles facultatifs du cahier tournent avant l'envoi ; le compte d'envoi est proposé ; un compte qui n'envoie
que du texte demande un accord explicite. Les pièces jointes et les images restent pour la suite de 07B.

## Ce qui change pour Alex

- **Répondre, Répondre à tous, Transférer** : sous chaque message ouvert du fil (Mails, colonne de lecture) et sur la
  page d'un mail. La page d'un mail n'a plus de zone de réponse en texte : ces boutons ouvrent la fenêtre de rédaction
  (mise en forme, bouton cliquable, aperçu).
- **Une réponse** part du compte qui a reçu le mail (affiché, non modifiable), reste dans le fil, et reprend le
  brouillon de réponse déjà ouvert sur ce mail au lieu d'en créer un second. « Répondre à tous » met les autres
  destinataires en copie, sans toi et sans doublon. « Suivre la réponse » (tâche en attente, relance après 5 jours)
  est dans la fenêtre.
- **Le message d'origine** est cité sous la réponse (« Le …, Camille a écrit : » puis « > … »), et **le message
  transféré** sous le texte d'un transfert (De, Date, Objet, À, Cc, puis son texte). Cette citation est protégée : elle
  se lit dans la fenêtre (« non modifiable ») et dans l'aperçu, elle part telle quelle, et l'éditeur n'y touche pas.
- **Un transfert** est un nouveau mail (objet « Fwd: … », hors du fil). Les pièces jointes du mail transféré ne sont
  pas encore reprises : la fenêtre le dit, et le contrôle avant envoi le rappelle.
- **« Proposer une réponse » (IA)** : le brouillon proposé s'ouvre dans la fenêtre (rechargée si elle était
  ouverte), à relire avant d'envoyer.
- **Compte proposé** pour un nouveau mail : celui rattaché au projet choisi, sinon celui qui porte le plus de mails du
  projet, sinon celui qui échange le plus avec les destinataires. Si projet et destinataires désignent deux comptes,
  rien n'est choisi en silence : la fenêtre montre les deux, avec leur raison. Un compte choisi à la main n'est jamais
  remplacé.
- **Contrôles avant envoi** (Corriger ou Poursuivre) : pièce jointe annoncée mais absente ; compte qui n'a jamais
  servi au projet alors qu'un autre en a l'habitude ; « Madame / Monsieur » avec un tutoiement ou des bises, ou tu et
  vous mélangés pour une seule personne ; prénom salué différent du destinataire ; jour qui ne correspond pas à la
  date (« lundi 23/12/2026 » est un mercredi) ; montant absent du mail d'origine ; réponse à six personnes ou plus ;
  numéro de compte, de carte, de registre national, mot de passe ou code dans le texte (nommés, jamais recopiés).
  Tout se calcule dans SYLAS : rien ne part vers un service pour ce contrôle. Ils sont recalculés à chaque essai.
- **Compte « texte seul »** : la fenêtre dit ce qui changera (boutons en « Libellé — adresse », liens en « texte
  (adresse) », mise en forme perdue…), l'aperçu montre exactement le texte qui partira, et l'envoi demande « Envoyer en
  texte seul » ou un autre compte. Le serveur refuse l'envoi sans cet accord.
- Correctif d'accessibilité : le lien « Fiche CRM : … » de la page d'un mail a une cible de 24 px.

## Technique

- Migration additive `202612220959_mails_reponses_transferts.sql` : `mail_drafts.reply_all`, `mail_drafts.forward_of`
  (un transfert est un `kind = 'new'`), deux contraintes.
- `compositions.ts` : `startComposition` (réponse, réponse à tous, transfert), `replyRecipients` ; une composition dit
  sa sorte, sa citation protégée (calculée comme à l'envoi), sa voie d'envoi ; une réponse garde le compte du mail ;
  envoi avec `acceptTextOnly` ; l'audit garde la sorte et « texte seul », jamais un destinataire ni un texte.
- `drafts.ts` : un texte écrit par l'ancien chemin (API `/api/mails/:id/draft`, proposition de l'IA) efface le
  document et passe à la révision suivante — une fenêtre ouverte le voit au lieu de l'écraser.
- `outbox.ts` : citation du message transféré ; un compte texte seul n'envoie que la partie texte.
- Nouveaux fichiers purs : `compose-checks.ts` (contrôles), `account-choice.ts` (décision du compte, plus la requête),
  `send-format.ts` (voie d'envoi, ce qu'un envoi texte fait perdre). `mime.ts` : `forwardSubject`, `forwardQuote`.
- Action `mail.compose.start` (autonome : rien n'est envoyé) ; routes `POST /api/mails/redaction/depuis`,
  `GET /api/mails/redaction/compte`.
- Écran : `composer-extras.tsx` (champ De, citation, avis texte seul), fenêtre et hôte étendus, `ReplyPanel` remplace
  `ReplyComposer`, boutons dans `thread-view.tsx`. L'enregistrement automatique en attente est annulé au moment
  d'envoyer (il aurait changé la révision envoyée).
- Tests : `mail-compose-checks.test.ts` (13), `mails-redaction.integration.ts` (11, dont réponse dans le fil chez le
  faux Gmail, transfert hors du fil, texte seul, compte proposé), `v7-mails-reponses.spec.ts` (3), `lot-02.spec.ts`
  mis à jour (la réponse proposée par l'IA s'ouvre dans la fenêtre).

## Limites

- Réponse vérifiée chez le faux Gmail ; chez le faux Microsoft Graph, la réponse passe par le même brouillon de
  réponse qu'avant (07A), sans nouveau test dédié.
- Aucun compte réel n'est encore en « texte seul » : la voie existe (réglage `sendFormat` du compte), sans écran pour
  la régler.
- Les contrôles sont des règles simples : un faux positif se règle par « Poursuivre l'envoi ».

## Ce qui reste (étape 07)

- 07B, dernière partie : pièces jointes (dont celles d'un transfert) et images (redimensionnement, texte alternatif,
  limites du compte, aucun partage public), aperçu avec pièces jointes identifiées.
- 07C : signatures selon le destinataire et le fil ; historique des versions.
- 07D : assistant de rédaction commun (M10) et réponses Messages (MSG9).
