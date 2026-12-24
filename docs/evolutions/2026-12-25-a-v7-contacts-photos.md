# 2026-12-25 — A — Communication V7, étape 14B : la photo des contacts

## Ce qui change pour Alex

- Sur une fiche, un clic sur le rond des initiales ouvre **Photo** : choisir une image, la cadrer, enregistrer, ou la retirer.
- Les photos déjà dans tes contacts iCloud apparaissent d'elles-mêmes à la relève suivante, quand la carte les contient.
- La même photo se voit dans l'annuaire, les favoris, la fiche flottante, « Mon réseau », les mails, les conversations directes et le
  résumé des messages.

## Choix

- La photo choisie dans SYLAS l'emporte et ne change rien dans iCloud. La retirer rend celle d'iCloud.
- L'image est redessinée dans le navigateur avant l'envoi : ni l'original, ni le lieu ou l'appareil notés dedans ne partent.
- Dans Mails, une adresse portée par deux fiches ne montre personne. Dans Messages, ni les groupes ni les conversations privées
  n'ont de portrait. Aucune reconnaissance de visage.

## Technique

- Migration `202612242342_contacts_photos.sql` : une table et une colonne. Action `crm.photo.*`, fermée aux agents. Aucune dépendance.
- L'empreinte est dans l'adresse de l'image : le navigateur la garde sept jours, une nouvelle photo se voit tout de suite.
- Tests : `contacts-photo.test.ts`, `contacts-photos.integration.ts`, `v7-contacts-photos.spec.ts`.

## Ce qui reste

- Une photo qu'iCloud donne par une adresse n'est pas téléchargée. Jamais vérifié avec le vrai carnet d'Alex ni une photo HEIC.
- Les photos des groupes de messagerie ne sont pas relevées.
