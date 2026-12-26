# 2026-12-26 — E — Communication V7, étape 17C : un logo dans les signatures

M11, 11.3 ([recette V7](../communication/RECETTE.md)). Choix d'Alex le 26/12/2026.

## Ce qui change pour Alex

- Réglages › Mails › Signatures : « Ajouter un logo » sous chaque signature. PNG, JPEG, WebP ou SVG ; description, largeur (40 à 300 px), lien au clic facultatif.
- Un logo déjà utilisé se reprend d'un clic dans une autre signature.
- Le bon logo suit la signature du projet, sans rien faire. Il se voit dans la rédaction et dans l'aperçu.
- « Modifier pour ce mail » › « Retirer le logo de ce mail » : la signature enregistrée ne change pas.

## Choix

- Le logo part **à l'intérieur du mail**. Aucune adresse publique : personne ne peut savoir par lui si un mail a été ouvert, et rien n'est publié.
- L'image est redessinée dans le navigateur, en 600 px de large au plus : ni l'original ni ses métadonnées ne partent. Un SVG devient une image, parce que les logiciels de mail ne l'affichent pas.
- La description est obligatoire : c'est tout ce qui reste quand une messagerie bloque les images.
- Compte « texte seul » : pas de logo, et la rédaction le dit.
- Les versions d'un brouillon gardent le texte de la signature, pas son logo.

## Technique

- Migration additive `202612261500_mails_logos.sql` : table `mail_logos`, colonnes `mail_signatures.logo` et `mail_drafts.signature_logo`.
- `src/domains/mail/logos.ts`, action `mail.logo.add` (interdite à une IA), routes `/api/mails/logos` et `/api/mails/logos/:id`.
- Un logo inutilisé s'efface trente jours après son dernier usage (ménage du worker).
