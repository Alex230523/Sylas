# SYLAS · Relève Beeper sur Mac

Version pilote autonome. Elle réutilise le fichier ~/Sylas/app/mac/messages/releve.py présent sur le Mac. Aucun changement dans le dépôt, Docker ou la base de données. Les tests exécutent la version fournie de releve.py, avec les réponses réseau simulées. Le lanceur vérifie l’empreinte du script local à chaque passage. Vérifie la première relève et le redémarrage avant de compter sur le service.

## Installation

1. Utilise le dépôt fusionné dans ~/Sylas/app. Si le service est déjà actif, ne le réinstalle pas.
2. Laisse Beeper, Tailscale et Docker ouverts. Arrête la relève manuelle avec Ctrl+C dans sa fenêtre. Ne lance jamais les deux relèves ensemble.
3. Dans Terminal, exécute sans sudo

       /usr/bin/python3 -I ~/Sylas/app/mac/messages/automatique/agent.py install

4. Vérifie que le domaine est exactement celui de ton SYLAS et réponds oui. Colle le jeton Beeper, sélectionne uniquement les comptes personnels et colle le jeton SYLAS de portée Messages. La frappe est invisible. Autorise le Trousseau si macOS le demande pour cette installation.
5. Contrôle l’état après quelques minutes avec

       /usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Relève/agent.py" status

Le résultat attendu est « 4/4 comptes à jour » si tu as choisi quatre comptes. Une simple demande de démarrage ne confirme pas le fonctionnement. Ferme le Terminal, reçois un message privé de test, vérifie son apparition une seule fois dans SYLAS. Répète après une veille et après une nouvelle ouverture de session. Un compteur à jour atteste uniquement du statut communiqué par la relève, pas de l’arrivée d’un message en base.

Dans Réglages Système → Général → Ouverture et extensions, ajoute Beeper aux applications ouvertes à la connexion et autorise l’agent en arrière-plan si nécessaire. Active aussi le démarrage de Docker et Tailscale si ces services tournent sur ce Mac. L’agent ne démarre pas ces applications à ta place.

## Indicateur facultatif dans Google Chrome sur le même Mac

Après installation, lance

    /usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Relève/agent.py" badge

Ouvre chrome://extensions, active le mode développeur puis choisis « Charger l’extension non empaquetée ». Sélectionne le dossier Extension indiqué par le Finder. Recharge SYLAS. Le bouton Beeper en bas à droite se réduit au clic. L’extension s’affiche sur toutes les pages du domaine configuré, y compris la page de connexion. Elle montre uniquement un état global et le nombre de comptes à jour. Ne l’active pas dans un profil Chrome partagé. Elle ne modifie pas le serveur, Safari et l’iPhone ne montrent pas ce bouton.

## Fonctionnement et limites

Le LaunchAgent local.sylas.releve démarre à la connexion de l’utilisateur. Il demande une relève toutes les deux minutes. Il peut rester inactif entre les passages. Pendant la veille la relève est suspendue. La reprise utilise la boucle, les filtres et le suivi de progression du script existant. L’agent conserve les mêmes identifiants de comptes, la génération et le point de départ de l’installation. Ni le rattrapage intégral, ni l’absence de doublons ne sont vérifiés sur la version réelle. Une réinstallation crée un nouveau point de départ. Aucun import historique ajouté. La relève manuelle ne sauvegarde pas sa progression. Les messages reçus entre son arrêt et la validation de la nouvelle configuration peuvent donc manquer. À partir de l’installation, progression.json conserve un curseur par compte, sans le texte. Le rattrapage traite au maximum 12 heures par passage, avec un recouvrement de cinq minutes. La déduplication finale dépend de SYLAS.

La configuration est enregistrée dans le Trousseau sous « SYLAS - Releve Beeper ». Le Trousseau peut demander une autorisation à Python. Utilise uniquement ta session personnelle de confiance. Les certificats racines du système sont exportés à chaque démarrage pour ce service uniquement. La vérification TLS reste active. Aucun jeton dans le plist, les arguments du processus, le badge ou les journaux du lanceur. Le fichier etat.json contient le bilan et l’heure. Au-delà de six minutes sans nouvelle ligne reconnue, le bilan devient ancien.

Si releve.py change, le service bloque le chargement. Fais vérifier la compatibilité de la nouvelle version et mettre à jour l’empreinte du lanceur avant réinstallation. Si la relève ne fonctionne pas, utilise la procédure ci-dessous. Ne partage jamais .env, les jetons ou les données du Trousseau.

## Désinstallation et retour au mode manuel

Retire l’extension éventuelle de chrome://extensions, puis lance

    /usr/bin/python3 -I ~/Sylas/app/mac/messages/automatique/agent.py remove

Si tu as effacé le dossier du dépôt, utilise la copie installée dans ~/Library/Application Support/SYLAS-Relève/agent.py avec la même commande remove. Le programme décharge l’agent, supprime sa configuration du Trousseau et retire ses propres fichiers. Les messages déjà transférés et les données de l’ancien script sont conservés. Les jetons restent valides chez les deux fournisseurs sauf révocation de ta part.

Après désinstallation, pour reprendre la relève manuelle avec le certificat préparé précédemment

    SSL_CERT_FILE="$HOME/.sylas/certificats.pem" python3 ~/Sylas/app/mac/messages/releve.py

## Tests

Dans le dossier automatique, exécute python3 -m unittest -v. Les tests emploient des données fictives et des services simulés. Ils ne sollicitent pas le Trousseau ni le serveur.
