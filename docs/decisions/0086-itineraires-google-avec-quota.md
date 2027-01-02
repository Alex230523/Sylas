# 0086 — Itinéraires Google : une clé branchée par Alex, un quota, des estimations à la demande

- **Date** : 2027-01-02
- **Statut** : Acceptée (réponses d'Alex du 1er janvier 2027 : « possible de faire une intégration Google Maps pour les trajets que j'utilise souvent ? », puis, sur l'envoi de ses adresses à Google : « Oui totalement toutes les datas possibles »)

## Contexte

Le lot 1 ([ADR 0085](0085-trajets-et-lieux-dans-agenda.md)) mesure les trajets qu'Alex a déjà faits. Pour un trajet jamais fait, ou pour un autre moyen de transport, il faut une estimation. Google la donne porte à porte, en transports en commun, à vélo, à pied et en voiture. Deux contraintes de SYLAS s'y opposent par défaut : « aucune requête cartographique externe implicite », et un budget de 10 € par mois, IA comprise.

## Décision

- **Rien ne part sans un geste d'Alex.** Il branche lui-même une clé de l'API Routes de Google (connexion récente demandée). Sans clé, SYLAS n'appelle jamais Google. `SYLAS_GOOGLE_ROUTES_URL=off` interdit tout appel, même avec une clé.
- **Ce qui part** : les deux adresses d'un trajet entre deux lieux fréquents, et le moyen de transport. Rien d'autre : ni nom de lieu, ni agenda, ni position. L'essai de la clé se fait entre deux lieux publics de Bruxelles.
- **Un quota mensuel compté par SYLAS** : 300 appels proposés, 9 000 au plus. Le palier gratuit de Google est de 10 000 appels « Essentials » par mois (relevé du 2 janvier 2027, inscrit dans [VEILLE-LEGALE.md](../VEILLE-LEGALE.md)). Au quota, SYLAS refuse d'appeler jusqu'au mois suivant. Un appel raté compte aussi.
- **Seulement des appels « Essentials »** : un masque de champs (durée, distance), pas de trafic en direct, pas de péages, pas d'étapes. La voiture est demandée « sans trafic ».
- **Une estimation à la demande, gardée trente jours.** La redemander plus tôt ne rappelle pas Google. Le lot 3 (heure de départ) lira ces estimations ; il ne devra pas appeler Google à chaque affichage.
- **Réservé à Alex** : l'estimation n'est pas une action ouverte aux agents. Une IA ne peut pas faire partir une adresse.
- **La clé est chiffrée** (`encryptField`), jamais affichée, jamais dans un journal. Débrancher l'efface.

## Conséquences

- Coût attendu : zéro, tant que le quota reste sous le palier gratuit. Google demande tout de même un compte de facturation avec une carte : le quota de SYLAS est le garde-fou, et Alex peut en poser un second dans la console Google.
- Sans trafic en direct, la durée en voiture est une durée moyenne. Le trafic en direct ferait passer chaque appel en « Pro » (palier gratuit plus bas) : à décider quand la voiture comptera vraiment.
- Le train reste chez iRail (horaires réels, gratuit, sans compte).
- Les événements (`calendar.routes_changed`) disent « branché », « débranché », « estimé » : ni adresse, ni durée.
- Si Google change ses paliers ou ses catégories, la veille de janvier le signale.

## Options écartées

- **Un service libre** (OpenRouteService, un serveur OSRM sur le NAS) : pas de transports en commun belges fiables, et Alex a demandé Google.
- **Estimer tous les couples de lieux d'avance** : trente lieux font 870 couples par moyen de transport ; la plupart ne servent jamais.
- **Passer par le registre des connecteurs** : il est fait pour ce qui se synchronise seul, à intervalle ; ici rien ne doit partir seul.
