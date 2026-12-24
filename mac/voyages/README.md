# SYLAS · Dossier surveillé des voyages (agent Python)

Le service `local.sylas.voyages` dépose dans SYLAS les exports Pin Traveler que tu poses dans
`iCloud Drive/SYLAS/Imports/PinTraveler/`. Il se réveille quand le dossier change, et tous les quarts d'heure.

- Il lit seulement les `.csv` de ce dossier (ni sous-dossiers, ni liens), attend qu'ils soient entièrement arrivés,
  les envoie en HTTPS avec un jeton de portée **Voyages**, puis les range dans « Traités » ou « Erreurs ».
- SYLAS n'importe rien seul : le dépôt attend ta validation dans **Voyages › Sources et imports**.
- Il ne supprime aucun fichier, ne contacte jamais Pin Traveler, et n'écrit ni jeton ni contenu dans son état
  (`~/Library/Application Support/SYLAS-Voyages/etat.json` : des comptes, une heure, la signature des fichiers en attente).
- Le jeton est dans le Trousseau. Le conteneur Docker n'a aucun accès à iCloud.

```bash
/usr/bin/python3 -I ~/Sylas/app/mac/voyages/agent.py install     # jeton demandé sans s'afficher
/usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Voyages/agent.py" status
/usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Voyages/agent.py" token      # remplacer le jeton
/usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Voyages/agent.py" uninstall
```

Le service tourne sur sa propre copie d'`agent.py` : une mise à jour de SYLAS ne le change pas ; relance `install`
depuis le dépôt pour le mettre à jour.

Tests (dossiers temporaires, réponses simulées, ni Trousseau ni réseau) : `python3 -m unittest -v test_agent`.

**Jamais lancé sur un Mac à ce jour.** À vérifier au premier essai : l'autorisation d'accès à iCloud Drive demandée
par macOS pour `/usr/bin/python3`, et le réveil du service à l'arrivée d'un fichier.

Pas à pas complet : [docs/runbooks/importer-pin-traveler.md](../../docs/runbooks/importer-pin-traveler.md).
