# 2026-12-22 — E — Communication V7, étape 07C : signatures et historique des versions (11.3, 11.4)

Troisième partie de l'étape 07 du chantier [Communication V7](../communication/README.md), après le bouton (07A) et
les capacités de l'éditeur, réponses, transferts et pièces jointes (07B).

## Ce qui change pour Alex

- **Réglages › Mails › Signatures** : par compte, une signature complète et une courte ; par projet existant, une
  complète et une courte qui priment sur celles du compte (Couple, Famille, Amis, Foyer et Vacances sont des catégories :
  refusés). Le texte est gardé tel que saisi : SYLAS n'invente ni fonction, ni téléphone, ni coordonnées.
- **Signature proposée dans la fenêtre de rédaction**, selon le compte et le projet, puis les destinataires et le fil :
  premier contact sur ce compte et ce projet → complète ; échanges déjà en cours → courte ; réponse dans un fil où Alex
  a déjà répondu → courte. Un échange sur un autre projet ne compte pas, et le nombre d'échanges ne joue pas : seule
  l'existence d'un échange compte. Destinataires mêlés (connus et inconnus) → la complète du compte, et une note
  « vérifie que cette signature convient à tous ». La proposition suit les destinataires tant qu'Alex n'a rien choisi.
- **Pied de rédaction : « Signature (compte) »** avec Automatique (et ce qu'elle a retenu), les signatures du compte et
  du projet, et Aucune. « Pourquoi cette signature ? » donne le motif. « Modifier pour ce mail » retouche la signature de
  ce mail seulement ; une retouche n'est jamais écrasée : changer de signature demande « Remplacer ma retouche » ou
  « Garder ma retouche ».
- La signature part **une seule fois, avant le texte cité**, séparée par « -- » (HTML et texte) ; les signatures de
  l'historique cité restent dans la citation. Elle apparaît dans l'aperçu.
- **« Versions »** dans le pied de chaque brouillon enregistré : l'heure, l'origine (manuelle, IA, restauration, autre
  fenêtre, texte d'origine) et la nature (« Texte modifié, objet », « 2 ajouts »…) de chaque version. Les
  enregistrements manuels rapprochés (moins de 5 minutes) forment une seule version ; une version identique à la
  précédente n'est pas gardée. Le texte d'origine est gardé avant le premier brouillon proposé par l'IA.
- **Comparer** deux versions : ajouts, suppressions, déplacements, texte, mise en forme, destination et libellé des
  boutons, liens, objet, signature, chacun en toutes lettres. **Voir** puis **Restaurer** une version : la restauration
  devient une nouvelle version, les plus récentes restent. Elle ne reprend que le texte et l'objet : ni destinataires,
  ni pièces jointes, ni compte d'envoi, ni signature ; liens, images et contraste sont revérifiés et ce qui manque est
  dit (« Version restaurée. À vérifier : … »). Rien n'est envoyé.
- **Deux fenêtres sur le même brouillon** : l'enregistrement de la fenêtre en retard n'écrase rien, sa variante est
  gardée dans les versions (« Variante d'une autre fenêtre ») pour la comparer, et la fenêtre propose « Garder ma
  version ».
- Cmd+Z reste l'annulation immédiate dans l'éditeur ; les versions sont l'historique qui survit à la fermeture.

## Technique

- Migration additive `202612221230_mails_signatures_versions.sql` : `mail_signatures` (compte, projet facultatif,
  complète / courte, une par combinaison), colonnes de signature de `mail_drafts` (choix, signature, texte de ce mail,
  retouchée, motif), `mail_draft_versions` (origine, nature, objet, document, signature).
- `signatures.ts` : enregistrement (projets existants seulement), choix pur `chooseSignature` et requête
  `suggestSignature` (échanges du compte, filtrés par projet). `compose-diff.ts` : comparaison pure de deux versions.
  `draft-versions.ts` : enregistrement regroupé (60 versions au plus, le texte d'origine toujours gardé), lecture,
  restauration à révision.
- `compose-doc.ts` : rendus HTML et texte avec la signature avant la citation. `compositions.ts` : signature à
  l'enregistrement, version manuelle à chaque sauvegarde, variante gardée sur conflit (réponse `conflict: true` au lieu
  d'une erreur, pour que la variante ne soit pas annulée avec la transaction). `drafts.ts` : versions « texte
  d'origine » et « IA » autour d'une proposition. `outbox.ts` : signature dans le mail envoyé ; versions effacées une
  fois le mail parti, comme à la suppression du brouillon.
- Actions `mail.compose.restore` (autonome : rien ne part, rien ne se perd), `mail.signature.save` et
  `mail.signature.delete` (validation d'Alex pour un agent). Événements `mail.signature_saved`,
  `mail.signature_deleted`, `mail.composition_restored`, sans texte.
- Routes : `GET|POST /api/mails/signatures`, `POST /api/mails/signatures/:id/supprimer`,
  `GET /api/mails/redaction/signature`, `GET /api/mails/redaction/:id/versions`, `GET …/versions/:vid`,
  `POST …/versions/:vid/restaurer`.
- Écran : `composer-signature.tsx`, `versions-panel.tsx`, `settings/mail-signatures.tsx`.
- Tests : `mail-signatures-versions.test.ts` (6), `mails-redaction.integration.ts` (17), `v7-mails-reponses.spec.ts` (6).

## Limites

- Signatures en texte simple (pas de mise en forme ni d'image dans la signature).
- Le panneau « Versions » liste et compare ; pas encore de vue côte à côte surlignée mot par mot.
- La politesse de fin (« Bien à toi ») n'est pas tirée de la signature : elle reste dans le texte.
- Vérifié sur les connecteurs simulés ; rendu de la signature dans de vrais clients à essayer sur un envoi à soi-même.

## Ce qui reste (étape 07)

- 07D : assistant de rédaction commun (M10) et réponses Messages (MSG9).
