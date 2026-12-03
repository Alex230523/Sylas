# Téléphone perdu, volé ou vendu

L'iPhone porte une passkey, l'app d'authentification (TOTP), une session SYLAS et un abonnement aux notifications. Objectif : couper tout cela **vite**, depuis un autre appareil.

## Avec un autre appareil (le Mac)

1. **Tailscale** (console, depuis n'importe quel navigateur) : supprimer ou désactiver l'iPhone. Il ne peut plus joindre SYLAS, même déverrouillé.
2. **SYLAS** depuis le Mac (passkey Touch ID) :
   - Réglages › **Sécurité** › Passkeys : supprimer celle de l'iPhone ;
   - Sessions ouvertes : « Déconnecter les autres appareils » ;
   - Réglages › **Notifications** › Appareils abonnés : « Retirer » l'iPhone (ses alertes ne s'afficheront plus sur son écran verrouillé) ;
   - Réglages › **Raccourcis iOS** : « Révoquer » le jeton de capture de l'iPhone (son Raccourci « Note dans SYLAS » cesse de fonctionner).
3. **Second facteur** : le secret TOTP était sur l'iPhone. Réglages › Sécurité : désactiver puis réactiver le TOTP sur le nouveau téléphone, et générer de **nouveaux codes de récupération** (les anciens sont annulés) → Bitwarden.
4. Si le téléphone était déverrouillé ou le code faible : changer le mot de passe de SYLAS (Réglages › Sécurité › Mot de passe) et celui de Bitwarden.

## Sans autre appareil

1. Depuis n'importe quel navigateur : console Tailscale → retirer l'iPhone.
2. Nouveau téléphone : installer Tailscale, se connecter au tailnet.
3. SYLAS : « Utiliser le mot de passe et le code de secours », puis **un code de récupération** (Bitwarden) à la place du code TOTP.
4. Reprendre les étapes 2 à 4 ci-dessus depuis le nouveau téléphone, puis y ajouter une passkey.

Plus de code de récupération non plus : [accès d'urgence](acces-d-urgence.md).

## Vérifier

Réglages › Journaux › **Journal d'audit** : les dernières connexions (`auth.session_created`) viennent bien de tes appareils. Une connexion depuis une adresse inconnue aurait déclenché l'alerte « Connexion depuis un nouvel appareil ».
