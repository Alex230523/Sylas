# Messages sur le Mac

Deux outils, indépendants l'un de l'autre :

| Outil                   | Ce qu'il fait                                                                                                           | Fichiers                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| **Relève automatique**  | Toutes les deux minutes, lit dans Beeper Desktop les conversations (deux sens, groupes) et les dépose dans SYLAS.       | `releve.py`, `automatique/`  |
| **Partager avec SYLAS** | Menu Services de macOS : copie un texte sélectionné et ouvre « Ajouter un message » dans SYLAS. Rien n'est envoyé seul. | `main.swift`, `installer.sh` |

Par défaut, la relève ne marque rien comme lu et n'envoie rien ; depuis la version 2.1, Alex peut l'y autoriser
([écriture](automatique/README.md#relève-21--non-lus-lectures-et-envois-24122026)). Depuis la version 2.2, elle apporte aussi un fichier quand Alex le demande dans SYLAS ; depuis la 2.3, elle envoie celui qu'il joint à une réponse. Elle ne supprime jamais rien dans Beeper. Elle lit les comptes
personnels choisis à l'installation (WhatsApp personnel, Messenger, Instagram, LinkedIn) et rien d'autre ; depuis
la version 2.0 (21/12/2026), leurs conversations dans les deux sens et leurs groupes, puis leurs archives
([détails](automatique/README.md#relève-20--conversations-dans-les-deux-sens-21122026)).

## Une seule relève officielle : l'agent Python

Le 19/12/2026, deux implémentations coexistaient : l'agent Python (`automatique/agent.py`, service
`local.sylas.releve`) et un agent Swift (`agent.swift`, service `be.sylas.messages.releve`). **L'agent
Python est l'implémentation officielle** et la seule maintenue :

- c'est celui qui tourne sur le Mac depuis le 18/12 (4 comptes sur 4 à jour) ;
- il est testé en CI (`test_agent.py`, `test_releve.py`), sans Trousseau ni réseau ;
- il garde ses jetons dans le Trousseau sans jamais les passer en argument d'une commande.

L'agent Swift a été retiré du dépôt. `service.sh` ne sert plus qu'à vérifier qu'il ne tourne pas
(`bash mac/messages/service.sh etat`) et à le retirer s'il avait été installé (`… retirer`).
**Jamais les deux en même temps** : l'agent Python refuse de s'installer si le service Swift est chargé.

Détails de l'agent (installation, mise à jour, vérification, retrait) : [automatique/README.md](automatique/README.md).

## Mode Terminal (dépannage)

`/usr/bin/python3 mac/messages/releve.py` lance une relève tant que la fenêtre reste ouverte. Elle ne
garde pas sa progression. Ne la lance jamais pendant que le service tourne (l'agent refuse alors de
s'installer, et les deux enverraient les mêmes messages — SYLAS les dédoublonne, mais c'est inutile).

## Partager avec SYLAS

```bash
bash mac/messages/installer.sh https://ton-domaine.ts.net
```

Sélectionne du texte dans n'importe quelle application, puis Services → Partager avec SYLAS. Le texte
reste au plus 90 secondes dans le presse-papiers, puis SYLAS s'ouvre sur « Ajouter un message » : tu
vérifies avant d'enregistrer.

## Ce qu'il ne faut jamais faire

- Afficher, coller ou partager un jeton (Beeper ou SYLAS), `.env`, ou le contenu du Trousseau.
- Désactiver la vérification TLS. L'agent exporte les certificats racines du système pour son propre
  Python, la vérification reste active.
- Modifier l'empreinte de `releve.py` dans `agent.py` pour faire passer une version non relue.
