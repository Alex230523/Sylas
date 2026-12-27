# 0070 — Biens immobiliers : problèmes et travaux

- **Date** : 2026-12-27
- **Statut** : Acceptée (réponses d'Alex du 27 décembre 2026 : pour un problème, garder « une tâche liée », « coût et qui paie », « artisan et échanges », « photos et documents »)
- **Lot** : hors lot, suite des ADR [0068](0068-biens-immobiliers.md) et [0069](0069-pret-et-simulateur-d-achat.md)

## Contexte

Une fuite, une panne, un sinistre, des travaux : Alex veut savoir pour chaque bien ce qui est en cours, ce que ça coûte, qui paie, qui s'en occupe, et retrouver les photos, le devis, la facture et les échanges.

## Décision

- **Un problème est un élément** (`items.kind = 'property_issue'`, table `property_issues`) rattaché à un bien. Il a sa page. Photos, devis, facture, mails, messages, rendez-vous et transactions s'y relient par les liens universels : rien n'est recopié.
- **Trois états** : ouvert, en cours, réglé. « Réglé » porte une date (aujourd'hui par défaut) ; rouvrir l'efface.
- **Une tâche est créée avec le problème** (« Fait suite à »), dans l'entité du bien. Régler le problème termine la tâche encore ouverte ; retirer le problème l'annule. **Le sens inverse n'existe pas** : terminer la tâche depuis Tâches ne règle pas le problème ; la page le signale. Un problème noté déjà réglé n'a pas de tâche.
- **Coût** : un devis et un coût final. Le montant retenu est le coût final, sinon le devis (dit « devis »).
- **Qui paie** : moi, le locataire, le bailleur, l'assurance, la copropriété, partagé. Sans réponse, le montant est compté à la charge d'Alex : mieux vaut un coût en trop qu'un coût oublié. « Partagé » compte en entier chez lui, faute de clé de partage.
- **Par année civile** : un problème compte dans l'année où il a été réglé, sinon dans celle où il a été ouvert. Ces montants s'affichent sur le bien, **à part des « charges par an »** : une réparation n'est pas une charge récurrente et n'entre pas dans le rendement.
- **L'artisan** (ou le syndic, l'assureur) est une fiche des Contacts : SYLAS tient le lien « Concerne » ; sa fiche montre le problème.
- **Un dépôt de photo ou de document** passe par le coffre chiffré de Documents (connexion récente, comme tout dépôt), puis par le lien « Pièce jointe de ». Aucun stockage propre aux biens.
- **Confidentialité** : l'événement dit qu'un problème a changé et le type de bien, jamais son titre, un nom ni un montant. Une IA note ou met à jour un problème sur validation ; elle ne le retire pas.

## Conséquences

- La tâche porte le titre du problème et le nom du bien : elle apparaît dans Tâches et sur Aujourd'hui comme les autres.
- Retirer un problème laisse ses documents dans Documents.
- Retirer un bien sort ses problèmes des écrans ; leurs tâches ouvertes restent, à fermer à la main.
- Les photos ne sont pas montrées en vignette : on ouvre le document.

## Alternatives écartées

- **Une simple tâche avec une étiquette** : ni coût, ni « qui paie », ni historique par bien.
- **Compter les réparations dans les charges par an** : le rendement d'une année bougerait à chaque fuite.
- **Régler le problème quand la tâche est terminée** : une tâche se coche vite ; le problème, lui, attend souvent la facture ou l'assurance.
