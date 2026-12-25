# Installer Home Assistant et brancher la maison

Quand : à l'installation du lot 9, puis pour changer le jeton de SYLAS ou mettre Home Assistant à jour. Décision : [ADR 0035](../decisions/0035-maison-et-streameo.md).

Home Assistant pilote la maison (lumières, chauffage, volets, prises, scènes…). SYLAS en lit les appareils par pièce et ne les pilote que sur ton clic ou une règle que tu as réglée. **Les serrures, l'alarme et les portes motorisées ne se pilotent jamais depuis SYLAS** : elles restent dans l'application Home Assistant.

Tout se fait dans le dossier `deploy/` du NAS.

## 0. Avant

- **RAM** : environ 500 Mo de plus (`free -h`).
- **Réseau** : Home Assistant tourne sur le réseau Docker de SYLAS, sans port publié sur le réseau de la maison. Les appareils Wi-Fi qu'il ne découvre pas seul s'ajoutent par leur adresse (intégration de la marque › adresse IP). Une clé **Zigbee** ou **Z-Wave** branchée en USB se donne au conteneur : dans `deploy/compose.yaml`, décommenter `devices:` sous `homeassistant` et mettre le chemin donné par `ls /dev/serial/by-id/`.
- **Sauvegarde** : la configuration de Home Assistant (`data/homeassistant`, sans son historique) part avec la sauvegarde de la nuit.

## 1. Démarrer Home Assistant

```bash
mkdir -p data/homeassistant
docker compose --profile maison up -d
docker compose --profile maison logs -f homeassistant   # attendre « Home Assistant initialized » (premier démarrage : 1 à 2 minutes)
```

Puis, dans `deploy/.env`, ajouter `maison` à `COMPOSE_PROFILES` (par exemple `COMPOSE_PROFILES=documents,finances,photos,notes,maison`) : le rituel mensuel mettra Home Assistant à jour avec le reste.

## 2. Faire confiance à Caddy

Home Assistant refuse (« 400 Bad Request ») une page qui passe par un relais qu'il ne connaît pas. Trouver le réseau Docker de SYLAS :

```bash
docker network inspect sylas_default --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}'   # par exemple 172.18.0.0/16
```

Ajouter à la fin de `data/homeassistant/configuration.yaml` (avec ce réseau-là) :

```yaml
http:
  use_x_forwarded_for: true
  trusted_proxies:
    - 172.18.0.0/16
```

```bash
docker compose restart homeassistant
```

## 3. Le compte et la maison

1. Ouvrir `https://<SYLAS_DOMAIN>:8040` (par Tailscale). Le premier écran crée le **compte propriétaire** : un mot de passe long, gardé dans Bitwarden (élément « SYLAS — Home Assistant »). Activer la double authentification dans le profil.
2. Ajouter les appareils (Paramètres › Appareils et services), ranger chacun dans sa **pièce** : SYLAS les montre par pièce. Pas à pas, et le lien avec l'électricité ou l'eau du plan : [ajouter-un-appareil-connecte.md](ajouter-un-appareil-connecte.md).
3. Créer les **scènes** utiles aux règles (Paramètres › Automatisations et scènes › Scènes) : par exemple « Soirée film » (salon tamisé à 20 %), « Absence » (chauffage en hors-gel, lumières éteintes), « Retour » (chauffage normal).
4. Sur l'iPhone : application **Home Assistant**, adresse `https://<SYLAS_DOMAIN>:8040` (Tailscale allumé). C'est par là, et seulement par là, qu'on ouvre la porte ou qu'on désarme l'alarme.

## 4. Brancher SYLAS

1. Dans Home Assistant : ton profil (en bas à gauche) › **Sécurité** › **Jetons d'accès longue durée** › Créer un jeton, nommé `SYLAS`. Le copier (il ne s'affiche qu'une fois) dans Bitwarden.
2. Dans SYLAS : **Réglages › Maison** › adresse `http://homeassistant:8123` (déjà remplie), adresse ouverte dans le navigateur `https://<SYLAS_DOMAIN>:8040`, le jeton › **Brancher Home Assistant**. SYLAS essaie le jeton, lit les appareils et dit combien il en a trouvé.
3. Choisir les scènes des règles : **Soirée Streameo** (au début et à la fin d'un film) et **Mode absence** (au départ et au retour), les boîtes mail qui répondent pendant un voyage et le texte de la réponse (`{retour}` devient la date du retour).
4. Page **Maison** : les pièces apparaissent ; allumer une lumière pour vérifier.

## 5. La réponse automatique des voyages

Elle demande une autorisation de plus aux boîtes mail. Une boîte branchée avant le lot 9 doit être **rebranchée une fois** :

- Gmail : ajouter la portée `https://www.googleapis.com/auth/gmail.settings.basic` à l'écran de consentement de l'application Google ([brancher-gmail.md](brancher-gmail.md)), puis Réglages › Mails › Reconnecter la boîte.
- Outlook : ajouter l'autorisation déléguée `MailboxSettings.ReadWrite` à l'application Microsoft ([brancher-outlook.md](brancher-outlook.md)), puis Réglages › Mails › Reconnecter.

Sans cela, le mode absence fonctionne pour la maison, et SYLAS te prévient que la réponse n'a pas pu être posée.

## Garder l'historique d'un capteur d'ambiance

Dans **Maison › Qualité de l'air et environnement**, ouvrir « Choisir un capteur à suivre » et cliquer **Garder l'historique** sur les capteurs voulus (température, humidité, CO₂, particules…). L'historique commence au relevé suivant (5 minutes) ; la courbe montre la moyenne du jour.

- Un capteur n'est proposé que s'il a une classe d'ambiance et une unité dans Home Assistant. Présence, mouvement, ouvertures, caméras, serrures et alarme ne sont jamais historisés.
- **Arrêter** garde ce qui est déjà relevé ; **Effacer** le supprime tout de suite.
- La durée de garde (90 jours par défaut, de 7 à 730) se règle au même endroit, avec la place occupée.
- Un trou dans la courbe veut dire que le capteur était indisponible, ou qu'il a changé d'unité.
- Chaque capteur a deux courbes : les 24 dernières heures (moyenne de chaque heure) et la moyenne de chaque jour. « Voir les valeurs » donne le détail, avec le minimum et le maximum de chaque heure.

## Changer le jeton, débrancher

- Nouveau jeton : en créer un dans Home Assistant, le coller dans Réglages › Maison (« Remplacer le jeton »), puis supprimer l'ancien dans Home Assistant.
- **Débrancher Home Assistant** (Réglages › Maison) efface le jeton et la copie de la maison dans SYLAS ; supprimer aussi le jeton dans Home Assistant.
- Jeton refusé (Connecteurs › Home Assistant « à réautoriser ») : il a été supprimé dans Home Assistant ; en recréer un.

## Mettre à jour

Home Assistant publie une version par mois. Au rituel mensuel ([mises-a-jour.md](mises-a-jour.md)) : lire les « Backward-incompatible changes » de la note de version, changer l'étiquette de l'image `ghcr.io/home-assistant/home-assistant` dans `deploy/compose.yaml` (une pull request de Dependabot le propose), puis `docker compose --profile maison up -d`. Vérifier ensuite la page Maison.

## Si ça ne marche pas

| Symptôme                                                     | Cause probable et remède                                                                                 |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `https://<domaine>:8040` répond « 400 Bad Request »          | Étape 2 : `trusted_proxies` absent ou mauvais réseau                                                     |
| « Home Assistant ne répond pas à cette adresse »             | Profil « maison » pas démarré : `docker compose --profile maison ps`                                     |
| « Home Assistant refuse ce jeton »                           | Jeton mal copié ou supprimé : en recréer un                                                              |
| Un appareil manque dans SYLAS                                | Il est d'un type que SYLAS ne montre pas (traqueur, caméra…), ou n'a pas été relu : « Relire la maison » |
| « Les serrures et l'alarme ne se pilotent pas depuis SYLAS » | Voulu : passer par l'application Home Assistant                                                          |
