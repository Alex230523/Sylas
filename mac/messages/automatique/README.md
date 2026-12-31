# SYLAS · Relève Beeper sur Mac (agent Python, version 2)

Le service `local.sylas.releve` démarre à l'ouverture de session et lance un passage toutes les deux
minutes. Il lit Beeper Desktop sur le Mac (API locale, `127.0.0.1:23373`) et dépose les nouveaux textes
privés entrants dans SYLAS, en HTTPS, avec un jeton de portée **Messages**.

## Ce qui a changé en version 2 (19/12/2026)

| Version 1 (installée le 18/12)                                                              | Version 2                                                                                                   |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Charge `~/Sylas/app/mac/messages/releve.py`, le fichier du dépôt.                           | Charge **sa propre copie**, installée avec lui dans `~/Library/Application Support/SYLAS-Relève/releve.py`. |
| Une mise à jour de SYLAS qui change `releve.py` arrête le service (« version différente »). | Une mise à jour de SYLAS ne change rien au service. Il change de version seulement par `agent.py update`.   |
| Une seule empreinte acceptée, écrite en dur.                                                | Une liste d'empreintes relues (`TRUSTED`) ; le test CI échoue si la version du dépôt n'y est pas.           |
| État visible seulement par la commande `status` ou l'extension Chrome.                      | Bilan envoyé à SYLAS après chaque passage : **Réglages → Messages → Relève automatique**, aussi sur iPhone. |

Le bilan est une liste fermée : réseau, état (`ok`, `catching_up`, `disconnected`, `beeper_error`,
`sylas_error`, `error`), heure du passage, nombre d'ajouts. Ni texte, ni nom de contact, ni identifiant
de compte, ni jeton. SYLAS refuse tout autre champ.

## Relève 2.0 : conversations dans les deux sens (21/12/2026)

`releve.py` 2.0 (Communication V7, MSG2 et MSG3) ne lit plus seulement les textes privés entrants :

- **les deux sens** : tes réponses aussi, même écrites depuis le téléphone ;
- **les groupes** de chaque compte choisi, y compris ceux qui apparaîtront plus tard (rien à ajouter un par un) ;
- les **pièces jointes décrites** (type, nom, taille, durée d'un vocal), sans jamais télécharger le fichier ;
- les textes longs jusqu'à 64 000 caractères ; au-delà, coupés **et signalés** ;
- les **références stables** (compte, conversation, message) : SYLAS range de vraies conversations, et rattache les
  messages déjà relevés par la version 1 ;
- les **archives** : une fois les nouveautés à jour, quelques pages plus anciennes à chaque passage, jusqu'au début de ce
  que Beeper restitue (sans notification).

La version 2.0 ne marque rien comme lu, n'envoie rien et n'écrit rien dans Beeper. L'exclusion d'une conversation et son
mode privé se règlent dans **Réglages → Messages → Conversations relevées**.

Mise à jour sur le Mac, une fois SYLAS déployé avec cette version :

```bash
/usr/bin/python3 -I ~/Sylas/app/mac/messages/automatique/agent.py update
/usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Relève/agent.py" version   # → releve.py 2.0
```

Le premier passage relit les dernières heures dans les deux sens, puis les archives remontent peu à peu.

## Relève 2.1 : non-lus, lectures et envois (24/12/2026)

`agent.py update` installe la version 2.1. À lui seul, il ajoute une chose : les **non-lus de Beeper** (une conversation lue
sur le téléphone le devient dans SYLAS). La relève reste en **lecture seule** tant que tu n'as pas lancé :

```bash
/usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Relève/agent.py" ecriture
```

1. Elle demande un **nouveau jeton Beeper qui autorise l'écriture** (Beeper → Réglages → Developers ou Integrations → « + »).
   La frappe est invisible, le jeton va dans le Trousseau. Révoque ensuite l'ancien dans Beeper.
2. Pour chaque compte, elle demande une **conversation d'essai** : tape le début de son nom, vérifie-le, réponds `oui`. Un vrai
   message part : « Essai d'envoi depuis SYLAS : 2\*3\*4 ». Choisis quelqu'un que tu as prévenu, ou une conversation avec
   toi-même. Laisse vide pour ne pas ouvrir l'envoi sur ce compte.
3. « Envoyer » apparaît dans SYLAS, au passage suivant, pour les réseaux dont **tous** les comptes choisis ont réussi l'essai.

Ensuite, à chaque passage et toutes les dix secondes entre deux passages :

- **ce que tu lis dans SYLAS** est marqué lu dans Beeper, jusqu'au dernier message que tu as vu et pas au-delà ;
- **ce que tu envoies depuis SYLAS** part une seule fois, après vérification du compte et de la conversation. Dans le doute
  (réseau coupé au mauvais moment), SYLAS affiche « Envoi à vérifier » : la relève n'essaie jamais une seconde fois.

Pour tout refermer : `agent.py lecture-seule` (même chemin que ci-dessus).

Limites : sans citation ; un fichier demande la version 2.3 (plus bas) ; Beeper transforme le Markdown, donc les caractères spéciaux sont protégés
quand l'essai montre que Beeper le comprend ; seules les 50 conversations les plus récentes de chaque compte disent leurs
non-lus. `update`, `token`, `ecriture` et `lecture-seule` attendent la fin du passage en cours, jusqu'à deux minutes.

## Relève 2.2 : photos, vocaux et fichiers à la demande (24/12/2026)

`agent.py update` installe la version 2.2. Aucun nouveau jeton : lire un fichier est une lecture, `ecriture` n'est pas
nécessaire.

- Quand tu demandes une pièce dans SYLAS, la relève retrouve **ce** message dans **cette** conversation, lit la pièce dans le
  Beeper du Mac et la dépose dans SYLAS. Une à la fois, 20 Mo au plus, jamais d'avance.
- Elle vérifie toutes les dix secondes entre deux passages : un fichier arrive en général en moins de vingt secondes.
- Elle n'accepte que les adresses internes de Beeper (`mxc://`, `localmxc://`), prises dans le message lui-même. SYLAS ne peut
  pas lui faire lire un fichier du Mac ni une adresse du Web, et un compte non choisi est refusé.
- Beeper fermé : la demande attend, deux jours au plus.

## Relève 2.3 : envoyer une photo ou un fichier (26/12/2026)

`agent.py update` installe la version 2.3. Si `ecriture` est déjà fait, rien d'autre ; sinon, il est nécessaire comme pour les
textes. Mets SYLAS à jour d'abord, l'agent ensuite.

- Un fichier par message, 20 Mo au plus. La relève le prend dans SYLAS, le confie au Beeper de ce Mac, puis envoie le message,
  une seule fois.
- Si le fichier n'arrive pas jusqu'à Beeper, rien ne part, pas même le texte ; SYLAS dit pourquoi.
- Quand Beeper annonce les limites d'une messagerie (taille, type, texte avec un fichier), elles sont vérifiées avant l'envoi.
- L'essai de `ecriture` porte sur un texte. Fais ton premier envoi de photo vers toi-même ou un proche prévenu.

## Relève 2.4 : relire les dernières heures à la demande (31/12/2026)

`agent.py update` installe la version 2.4. Aucun nouveau jeton, `releve.py` ne change pas. Mets SYLAS à jour d'abord, l'agent ensuite.

- Dans SYLAS, Réglages › Messages › Relève automatique : « Demander un rattrapage » (24 heures ou 3 jours).
- La relève reçoit la demande à son passage suivant, en même temps que la vérification de son jeton, et recule son
  curseur d'autant : jamais plus de 72 heures, jamais avant le début de la relève. Une valeur inattendue est ignorée.
- Elle relit par tranches de 12 heures, une par passage : trois jours demandent une douzaine de minutes.
- Rien n'est doublé : SYLAS reconnaît un message déjà reçu. La relève ne fait toujours que lire dans Beeper.

## Passer de la version 1 à la version 2

Après la mise à jour de SYLAS sur le Mac (le dépôt `~/Sylas/app` contient alors l'agent 2) :

```bash
/usr/bin/python3 -I ~/Sylas/app/mac/messages/automatique/agent.py update
/usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Relève/agent.py" version
/usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Relève/agent.py" status
```

`update` attend la fin d'un passage en cours, copie l'agent et `releve.py`, puis relance un passage. Il ne
touche **ni au Trousseau, ni aux comptes choisis, ni à la progression** : pas de nouvelle date de départ,
pas de jeton à ressaisir. Le service garde le même nom et le même plist. Attendu : « Agent 2.0 ·
releve.py 1.0 », puis « 4/4 comptes à jour ». Dans SYLAS, Réglages → Messages affiche alors l'état par
compte.

Si `update` répond « Agent non installé », le service n'est pas chargé : vérifie avec `status` avant de
faire quoi que ce soit, et n'installe pas une seconde fois.

## Première installation (seulement si aucun service ne tourne)

1. Laisse Beeper, Tailscale et Docker ouverts. Arrête toute relève en Terminal (Ctrl+C).
2. Dans SYLAS, Réglages → Raccourcis iOS : crée un jeton « Messages ». Il ne s'affiche qu'une fois.
3. Dans le Terminal, sans sudo :

   ```bash
   /usr/bin/python3 -I ~/Sylas/app/mac/messages/automatique/agent.py install
   ```

4. Vérifie le domaine affiché et réponds `oui`. Colle le jeton Beeper (lecture seule), choisis
   uniquement les comptes personnels, colle le jeton SYLAS. La frappe est invisible. Autorise le
   Trousseau si macOS le demande.
5. Dans Réglages Système → Général → Ouverture et extensions, ajoute Beeper aux applications ouvertes à
   la connexion et autorise l'agent en arrière-plan.

Une installation crée une nouvelle date de départ : les messages antérieurs ne sont pas importés.

## Remplacer le jeton SYLAS (après une fuite)

Un jeton affiché dans un Terminal, une capture ou une conversation est **compromis** : on le remplace, sans
réinstaller (les comptes, la date de départ et la progression restent).

1. Dans SYLAS, Réglages → Raccourcis iOS : crée un nouveau jeton « Messages ». Ne le colle nulle part ailleurs
   que dans l'invite de l'étape 2.
2. Dans le Terminal :

   ```bash
   /usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Relève/agent.py" token
   ```

   L'agent vérifie le nouveau jeton auprès de SYLAS, attend la fin d'un passage en cours, puis l'enregistre
   dans le Trousseau. La frappe est invisible ; rien n'est affiché ni écrit ailleurs.

3. Dans Raccourcis iOS, **révoque l'ancien** (le plus ancien jeton Messages). Réglages → Messages ne doit plus
   signaler qu'un seul jeton actif, et le prochain passage (deux minutes) le montre à jour.

La commande `token` existe à partir de l'agent 2.0 : lancer `update` d'abord.

## Veille, redémarrage, reprise

Pendant la veille, rien ne tourne. Au réveil, launchd relance un passage. Chaque compte repart de son
dernier passage réussi, avec cinq minutes de recouvrement et douze heures de rattrapage par passage
(« rattrapage en cours » dans SYLAS tant qu'il reste du retard). Seuls les textes encore présents dans
Beeper sont récupérés. SYLAS dédoublonne chaque message par une empreinte opaque (`message_receipts`) :
un message déjà reçu, même supprimé depuis, n'est jamais importé deux fois.

Dans SYLAS, l'indicateur passe à « en retard » après six minutes sans passage et à « arrêtée » après une
heure (Mac en veille, éteint, session fermée, Beeper fermé).

## Certificats

Le Python de macOS (`/usr/bin/python3`) n'utilise pas le Trousseau système pour TLS. À chaque passage,
l'agent exporte les certificats racines du système (`racines.pem`) et les donne à son propre Python. La
vérification TLS reste **toujours** active : un certificat refusé donne « Certificat à vérifier », jamais
une connexion non vérifiée.

## Mettre à jour `releve.py` (pour qui développe)

`releve.py` est exécuté avec les jetons en mémoire : une version modifiée doit être relue avant de
tourner. La procédure :

1. Modifier `releve.py` et ses tests (`test_releve.py`).
2. Relire le changement, puis ajouter sa nouvelle empreinte à `TRUSTED` dans `agent.py`, avec un numéro
   de version (`python3 -c "import agent; print(agent.fingerprint(open('../releve.py','rb').read()))"`
   depuis ce dossier). Garder les anciennes tant qu'un Mac peut les avoir installées.
3. La CI lance `test_agent.py` : elle échoue si la version du dépôt n'est pas dans `TRUSTED`.
4. Après déploiement, Alex lance `agent.py update`. Jusque-là, le service garde l'ancienne version.

Ne jamais modifier une empreinte pour faire passer une version non relue.

## Commandes

| Commande (`/usr/bin/python3 -I <agent.py> …`) | Effet                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| `install` (depuis le dépôt)                   | Première installation : comptes, jetons, nouvelle date de départ.               |
| `update` (depuis le dépôt)                    | Passe à la version du dépôt, garde Trousseau et progression.                    |
| `token`                                       | Remplace le seul jeton SYLAS (vérifié avant), garde le reste.                   |
| `ecriture`                                    | Autorise les lectures et les envois : jeton Beeper, puis un essai par compte.   |
| `lecture-seule`                               | Referme l'écriture.                                                             |
| `status`                                      | Dernier bilan local et état de chaque compte.                                   |
| `version`                                     | Versions de l'agent et de `releve.py` installés.                                |
| `badge`                                       | Ancienne extension Chrome (facultative, remplacée par l'indicateur dans SYLAS). |
| `remove`                                      | Décharge le service, efface son entrée du Trousseau et ses fichiers.            |

## L'extension Chrome

L'indicateur intégré à SYLAS la remplace : il marche aussi dans Safari et sur l'iPhone, sans
installation ni hôte de messagerie native. Une fois l'indicateur vérifié dans Réglages → Messages,
retire l'extension dans `chrome://extensions` ; `remove` efface aussi l'hôte natif. La commande `badge`
reste pour l'instant, pour ne rien casser chez qui l'utilise.

## Retrait et retour au mode manuel

```bash
/usr/bin/python3 -I ~/Sylas/app/mac/messages/automatique/agent.py remove
```

Les messages déjà dans SYLAS restent. Les jetons restent valides chez Beeper et SYLAS tant que tu ne les
révoques pas (SYLAS : Réglages → Raccourcis iOS).

## Tests

```bash
cd mac/messages/automatique && python3 -m unittest -v
cd mac/messages && python3 -m unittest -v test_releve
```

Données fictives, services simulés : ni Trousseau, ni réseau, ni Beeper.
