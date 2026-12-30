# 2026-12-30 — I — Inventaire, étape 6 : le ticket d'achat remplit la fiche

Suite de la refonte d'Inventaire demandée par Alex le 30/12.

## Ce qui change pour Alex

- Sur la fiche d'un objet, panneau « Facture et garantie » : chaque document relié a un bouton **« Remplir la fiche »**.
- SYLAS fait lire le ticket ou la facture par Claude et remplit les **champs vides** : date d'achat, prix, marque, modèle, numéro de série, fin de garantie.
- L'écran dit ce qui a été rempli, ce qui a été laissé tel quel (ce que tu avais déjà écrit), et le vendeur lu.
- Sans garantie écrite sur le document, la fin de garantie est posée à deux ans après l'achat (la garantie légale), et l'écran le dit.

## Comment faire

1. Ranger le ticket ou la facture (PDF) dans Documents.
2. Sur la fiche de l'objet, le relier (« Relier »).
3. Cliquer « Remplir la fiche », puis vérifier.

## Limites, voulues

- **Un PDF avec du texte seulement.** Une photo de ticket n'est pas lue : SYLAS masque les numéros sensibles avant tout envoi, et une image ne se masque pas. Le ticket reste relié comme preuve ; la fiche se remplit à la main.
- **Les papiers d'identité et la santé ne partent jamais.**
- Rien n'est remplacé : un champ déjà rempli reste tel quel.
- Une connexion récente est demandée, comme pour la lecture d'un document.
- Pas de création d'objet directement depuis un ticket : l'objet existe d'abord.

## Technique

Usage `ticket` (Haiku), prompt `ticket-v1`, sans outil ; `src/domains/inventory/receipt.ts` ; route `POST /api/inventaire/objets/:id/documents/:documentId/lire` ; audit `inventory.object_read_by_ai` (noms des champs seulement). Aucune migration. Décision : ADR 0052, mise à jour du 30/12/2026.
