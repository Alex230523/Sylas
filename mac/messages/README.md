# Relève locale de SYLAS

Le service « Partager avec SYLAS » reste indépendant. Pour la relève automatique, utilise le service ci-dessous ou le mode Terminal, un seul à la fois.

## Agent Python déjà installé

Si le service local.sylas.releve est chargé, conserve-le. N’active pas le service Swift en parallèle.
Vérifie avec la commande suivante.

    /usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Relève/agent.py" status

La version Python et le badge Chrome sont conservés dans le dossier automatique.
Un remplacement de jeton par réinstallation change la date de départ.
Pour les tests locaux, lance aussi la suite dans automatique avec python3 -m unittest.

## Activer le service Swift

1. Vérifie que le serveur SYLAS a reçu la migration 0063 (anciennement 0061) et la route de dépôt. Arrête une éventuelle relève en Terminal avec Ctrl+C.
2. Connecte dans Beeper Desktop les comptes personnels souhaités. Active son API locale et crée un jeton de lecture seule. Garde Beeper ouvert pendant la relève. Pour une reprise sans intervention, ajoute Beeper aux applications ouvertes avec ta session Mac.
3. Dans SYLAS, ouvre Réglages → Raccourcis iOS et crée un jeton Messages.
4. Depuis la racine du dépôt, exécute la commande suivante.

```bash
bash mac/messages/service.sh installer
```

Vérifie le domaine affiché. Saisis les jetons dans les invites masquées et choisis les numéros des comptes séparés par des espaces. Exclus les comptes professionnels. Les autorisations de l’API peuvent être plus larges que la sélection. La relève retient uniquement les textes privés entrants des comptes sélectionnés. Les comptes WhatsApp Business ne sont pas distingués automatiquement si Beeper leur attribue le même nom de réseau.

Le programme vérifie les jetons avant leur enregistrement dans le trousseau macOS. Le service utilisateur démarre à l’ouverture de session et tente un passage toutes les deux minutes. Le Terminal peut être fermé. Une veille du Mac, une déconnexion ou la fermeture de Beeper interrompt la relève. Après reprise, le service repart du dernier passage réussi de chaque compte, avec cinq minutes de recouvrement et douze heures de rattrapage maximum par compte et par passage. Seuls les textes encore disponibles dans Beeper peuvent être récupérés. Les messages antérieurs à la première configuration sont exclus.

## Vérifier et piloter

Envoie un message test depuis un autre compte, puis vérifie la présence d’un seul extrait dans Messages après deux passages. Un bilan local décrit le dernier passage, indépendamment de l’état actuel de Beeper. Le fichier etat.json contient les dates, les compteurs, les plateformes et des empreintes de compte. Les extraits sont limités à 4 000 unités UTF-16. Les lectures, suppressions et modifications ne sont pas synchronisées.

| Commande depuis le dépôt                 | Effet                                                                   |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| `bash mac/messages/service.sh etat`      | Affiche le dernier bilan et le statut du service                        |
| `bash mac/messages/service.sh pause`     | Suspend les passages et le démarrage automatique                        |
| `bash mac/messages/service.sh reprendre` | Reprend avec les jetons et dates existants                              |
| `bash mac/messages/service.sh installer` | Reconfigure les comptes et les jetons, avec une nouvelle date de départ |
| `bash mac/messages/service.sh retirer`   | Retire le service, ses jetons locaux et son bilan                       |
| `bash mac/messages/service.sh test`      | Vérifie la compilation et le lancement sans accès au trousseau          |

Pour révoquer les jetons, utilise aussi les réglages de Beeper et de SYLAS. Le retrait du service laisse les extraits existants dans SYLAS. Pour remplacer un programme déjà installé par une nouvelle version, retire-le puis réinstalle-le. Le mode temporaire `/usr/bin/python3 mac/messages/releve.py` conserve sa configuration uniquement pendant son exécution.
