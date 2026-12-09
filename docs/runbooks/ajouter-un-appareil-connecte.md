# Ajouter un appareil connecté (et le relier à l'électricité ou à l'eau)

Pour : une prise connectée, un compteur d'électricité (Linky, compteur P1, Shelly EM), un compteur d'eau, un capteur de température, une lampe… Home Assistant parle aux appareils ; SYLAS lit Home Assistant. Il n'y a donc jamais rien à brancher dans SYLAS lui-même.

Avant : Home Assistant installé et branché à SYLAS ([installer-home-assistant.md](installer-home-assistant.md)).

## 1. Dans Home Assistant (5 minutes)

1. **Paramètres › Appareils et services › Ajouter une intégration**, puis choisir la marque ou le protocole (Shelly, Zigbee, Matter, P1 Monitor, Linky…). La plupart des appareils du réseau local sont même proposés tout seuls (« Découvert »).
2. Donner une **pièce** à l'appareil (Garage, Cuisine…) : SYLAS range les appareils par pièce.
3. Pour un compteur : vérifier qu'il a bien une **unité** (kWh ou W pour l'électricité, L ou m³ pour l'eau). C'est elle qui dit à SYLAS à quel réseau il appartient.

## 2. Dans SYLAS : rien à faire

La maison est relue toutes les 5 minutes (ou tout de suite : **Maison › Relire la maison**). L'appareil apparaît dans sa pièce, ses mesures dans **Capteurs**. Une prise ou une lampe se pilote aussitôt ; une serrure, l'alarme et les portes motorisées se lisent seulement (règle de sécurité du lot 9).

## 3. Le relier au plan : électricité, eau

Deux chemins, sans taper d'identifiant :

- **Depuis Maison** : dans **Capteurs**, un compteur en kWh, W, L ou m³ propose **Relier au plan**. Choisir la partie du Homestead (la maison, la serre, la phyto-épuration…) et le sens (consomme ou produit), puis **Relier à : Électricité** (ou Eau). Le capteur affiche ensuite « Relié au plan : Électricité · Maison principale ».
- **Depuis le plan 3D** : ouvrir la partie, fenêtre **Énergie** (ou **Eau**) › **Ajouter une estimation** › **Appareil de Home Assistant** : les compteurs qui vont avec le réseau choisi sont en tête (« Conseillés pour : Électricité »), le nom se remplit tout seul. Garder ou corriger l'estimation par jour.

Le plan montre alors, à côté de l'estimation, la **valeur mesurée** du compteur, et la vue Électricité ou Eau en tient compte.

Pour un chauffage mesuré en kWh : choisir le réseau **Chaleur** à la main (un kWh peut être de l'électricité ou de la chaleur).

## Si ça ne marche pas

- L'appareil n'apparaît pas dans SYLAS : **Maison › Relire la maison** ; s'il manque toujours, vérifier dans Home Assistant qu'il n'est pas désactivé. SYLAS ne garde jamais les personnes, les positions ni les caméras.
- Pas de « Relier au plan » : le capteur n'a pas d'unité d'électricité ou d'eau (une température, une humidité). Il se relie quand même depuis le plan 3D, dans « Autres capteurs ».
- « Pose d'abord une partie sur le plan » : le Homestead n'a encore aucune partie ; en poser une dans le plan 3D.
