# 2026-12-24 — H — Communication V7, étape 13A : ton style, tes signatures, les grosses pièces Outlook

Les restes de M10 et M11 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- **Réglages › Mails › Mon style personnel** : pour un projet et un type de relation (proches, professionnel, autres), SYLAS relit
  tes mails envoyés, après ton accord, et affiche ce qu'il en retient. Tu corriges, suspends, réinitialises ou effaces.
- Dans l'**assistant de rédaction**, « Mon style » réécrit le passage choisi avec le profil affiché. Si les destinataires
  relèvent de plusieurs profils, tu choisis ; sans profil, le bouton n'apparaît pas.
- **Signatures** : gras, italique, souligné, petit, couleurs et liens, gardés jusqu'au mail envoyé.
- **Outlook** : une pièce peut dépasser 3 Mo, dans la limite de 18 Mo par mail.

## Choix

- Le relevé se fait sur place, sans IA. Il ne garde que des choix pris dans des listes fermées : aucune phrase, aucun nom.
- Moins de cinq mails utilisables : pas de profil. Une habitude peu nette reste « selon le mail ».
- La réécriture suit la règle de l'assistant : le passage choisi seulement, après accord, destination et coût affichés.
- La signature s'affiche sur fond blanc, même en thème sombre : ses couleurs sont celles que verra le destinataire.

## Technique

- Migration `202612241842_mails_style_signatures.sql` : table `writing_styles`, colonnes `runs` et `signature_runs`.
- `src/domains/writing/style.ts`, `style-traits.ts` ; actions `writing.style.learn|update|delete`, fermées aux agents.
- `uploadDraftAttachment` (`src/connectors/microsoft/graph-api.ts`) : session d'envoi, morceaux de 3,2 Mo, trois essais, adresses
  Microsoft seulement, sans le jeton du compte ni l'adresse dans les erreurs.
- Tests : `writing-style.test.ts`, `writing-style.integration.ts`, `v7-mails-style.spec.ts`, cas ajoutés à `mail-attachments.test.ts` et
  `mails-redaction.integration.ts`. Aucune dépendance.

## Ce qui reste

- Ni image ni logo dans une signature. Le style se lit dans les mails, pas dans les messageries.
- Rien n'a été vérifié sur un vrai compte Outlook ou Gmail, ni avec la vraie IA.
