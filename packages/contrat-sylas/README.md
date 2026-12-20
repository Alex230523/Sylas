# Contrat SYLAS v1.0

La petite API qu'une application d'Alex (Powerchair Manager, Prêt, Volte, toute future application) expose pour rejoindre le **méga hub** de SYLAS : SYLAS y lit les tâches, les demandes des utilisateurs et les indicateurs de l'application, et peut fermer une tâche quand Alex le valide.

| Document                                                                        | Rôle                                                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [`contrat.ts`](contrat.ts)                                                      | **Source de vérité** : schémas Zod 4, constantes, chemins                                         |
| Ce README                                                                       | Spécification lisible et guide d'implémentation                                                   |
| [PROMPT-APPLICATION.md](PROMPT-APPLICATION.md)                                  | Prompt à coller dans l'agent de code d'une application pour qu'il implémente le contrat et la clé |
| [ADR 0021](../../docs/decisions/0021-contrat-sylas.md)                          | Pourquoi ce contrat, et les solutions écartées                                                    |
| [Runbook « brancher une application »](../../docs/runbooks/brancher-une-app.md) | Le pas à pas d'Alex, une fois l'application prête                                                 |
| [Cahier des charges du méga hub](../../docs/cahier-des-charges/mega-hub.md)     | Ce que SYLAS fait des données (liste unifiée, urgence, point hebdo)                               |
| [STREAMEO.md](STREAMEO.md) et [`streameo.ts`](streameo.ts)                      | Lot 9 : le contrat **Streameo v1**, à part : là, c'est Streameo qui envoie ses lectures à SYLAS   |

Si ce README et `contrat.ts` divergent, `contrat.ts` a raison, et ce README est à corriger.

## En bref

```
  SYLAS (NAS, worker)                                  Application (Powerchair Manager…)
  ───────────────────                                  ─────────────────────────────────
  toutes les 5 minutes ── GET /info ─────────────────► qui es-tu, que sais-tu faire ?
                       ── GET /tasks?updatedSince=… ─► tâches changées (pages)
                       ── GET /requests?… ───────────► demandes changées (pages)
                       ── GET /metrics ──────────────► indicateurs
  après le clic d'Alex ── POST /tasks/{id}/close ────► ferme la tâche (idempotent)
```

- **SYLAS va chercher, l'application ne pousse rien.** Le NAS n'accepte aucune connexion entrante : pas de webhook.
- Toutes les routes sont sous **`<base>/api/sylas/v1`**, en **HTTPS**.
- Chaque appel porte **`Authorization: Bearer sylas_app_…`** : une clé propre à SYLAS, créée dans l'application, qui n'en garde que l'empreinte SHA-256.
- Corps en JSON (UTF-8). Noms de champs en anglais. Instants en ISO 8601 avec fuseau (`2026-12-02T09:30:00Z`), dates de calendrier en `AAAA-MM-JJ`.
- SYLAS valide **chaque** réponse avec les schémas de `contrat.ts`. Une réponse hors contrat est refusée en entier ; Alex voit dans **Connecteurs** la route et le champ en cause (« réponse hors contrat SYLAS (/tasks : champ items.3.dueOn, invalid_type) »), jamais la valeur reçue.

## Routes

| Méthode | Chemin (sous `/api/sylas/v1`) | Capacité requise | Réponse (schéma de `contrat.ts`)                         |
| ------- | ----------------------------- | ---------------- | -------------------------------------------------------- |
| GET     | `/info`                       | aucune           | `infoSchema`                                             |
| GET     | `/tasks`                      | `tasks`          | `taskPageSchema` : `{ items: Task[], nextCursor }`       |
| GET     | `/requests`                   | `requests`       | `requestPageSchema` : `{ items: Request[], nextCursor }` |
| GET     | `/metrics`                    | `metrics`        | `metricsSchema` : `{ metrics: Metric[], generatedAt }`   |
| POST    | `/tasks/{id}/close`           | `close_task`     | `closeTaskResponseSchema` : `{ ok: true, task: Task }`   |

Une application n'annonce que les capacités qu'elle implémente : SYLAS n'appelle jamais une route dont la capacité n'est pas annoncée par `/info`. Sans `close_task`, le bouton « Fermer dans l'app » n'apparaît pas dans SYLAS.

## Authentification

- **Forme de la clé** : `sylas_app_` suivi de 32 octets aléatoires en base64url, soit 43 caractères (`API_KEY_PATTERN`). SYLAS refuse toute autre forme avant même d'appeler.
- **Création** : dans l'administration de l'application (section « SYLAS »). La clé n'est affichée qu'une fois ; Alex la range dans Bitwarden et la colle dans SYLAS.
- **Stockage côté application** : seulement l'empreinte SHA-256 (hexadécimale), jamais la clé. Plusieurs clés peuvent être actives (changement sans coupure), chacune révocable.
- **Vérification** : empreinte de la clé reçue → recherche d'une clé non révoquée. Absente, mal formée, inconnue ou révoquée → **401**.
- La clé ne passe jamais dans l'adresse, ni dans les journaux, ni dans l'audit, ni dans les messages d'erreur.
- **Stockage côté SYLAS** : chiffrée avec les secrets du connecteur ([SECURITE.md](../../docs/SECURITE.md)). SYLAS ne l'envoie qu'aux routes du contrat, sous l'adresse enregistrée.
- **HTTPS obligatoire** : SYLAS refuse une adresse `http://`, sauf `localhost` et `127.0.0.1` (tests).

## `GET /info`

```json
{
  "contract": "1.0",
  "app": { "id": "powerchair-manager", "name": "Powerchair Manager", "version": "2.4.0", "url": "https://pcm.example.test" },
  "capabilities": ["tasks", "requests", "metrics", "close_task"]
}
```

| Champ          | Règle                                                                                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`     | Version du contrat implémentée, `1.x`. SYLAS refuse `2.x` sur cette route.                                                                                                  |
| `app.id`       | Identifiant court et **stable** (`powerchair-manager`, `pret`, `volte`), `[a-z0-9]` et tirets. SYLAS refuse une adresse qui répond pour un autre `id` que celui enregistré. |
| `app.name`     | Nom affiché dans SYLAS (80 caractères au plus). SYLAS suit ses changements.                                                                                                 |
| `app.version`  | Facultatif : version de l'application, pour le diagnostic.                                                                                                                  |
| `app.url`      | Adresse de l'application pour Alex (bouton « Ouvrir »), `http(s)://`.                                                                                                       |
| `capabilities` | Parmi `tasks`, `requests`, `metrics`, `close_task`.                                                                                                                         |

SYLAS appelle `/info` en premier à chaque lecture, et au branchement pour essayer la clé avant de l'enregistrer.

## Tâches : `GET /tasks`

Les tâches du hub de gestion de l'application (ce qu'il y a à faire, pour Alex ou son équipe).

```json
{
  "items": [
    {
      "id": "T-1042",
      "title": "Valider l'inscription de l'équipe au championnat",
      "status": "open",
      "priority": "high",
      "dueOn": "2026-12-10",
      "url": "https://pcm.example.test/hub/taches/T-1042",
      "assignee": "Alex",
      "group": "Club Exemple",
      "updatedAt": "2026-12-02T09:30:00Z"
    }
  ],
  "nextCursor": "eyJ1IjoiMjAyNi0xMi0wMlQwOTozMDowMFoiLCJpIjoiVC0xMDQyIn0"
}
```

| Champ       | Type                                                  | Règle                                                                                       |
| ----------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `id`        | texte, 1 à 200                                        | Identifiant **stable** dans l'application ; SYLAS le renvoie tel quel pour fermer la tâche. |
| `title`     | texte, 1 à 500                                        | Ce qu'Alex lit dans le hub (voir « Données » plus bas).                                     |
| `status`    | `open`, `in_progress`, `waiting`, `done`, `cancelled` | `done` et `cancelled` = fermée : la tâche quitte la liste de SYLAS.                         |
| `priority`  | `low`, `normal`, `high`, `urgent`                     | Avec l'échéance, fixe l'urgence dans le hub.                                                |
| `dueOn`     | `AAAA-MM-JJ` ou `null`                                | Échéance (date de calendrier, sans heure).                                                  |
| `url`       | `http(s)://…` ou `null`                               | Lien direct vers la tâche dans l'application.                                               |
| `assignee`  | texte ou `null`                                       | Qui s'en occupe.                                                                            |
| `group`     | texte ou `null`                                       | Regroupement côté application : club, client, équipe…                                       |
| `updatedAt` | instant ISO 8601 avec fuseau                          | Dernière modification d'**un** des champs ci-dessus.                                        |

## Demandes : `GET /requests`

Les demandes des utilisateurs de l'application (support, accès, bug, idée).

```json
{
  "items": [
    {
      "id": "R-311",
      "subject": "Accès bloqué au compte",
      "status": "new",
      "priority": "urgent",
      "requester": { "name": "Camille Exemple", "email": "camille@example.test" },
      "summary": "Ne peut plus se connecter depuis la mise à jour.",
      "receivedAt": "2026-12-02T08:12:00Z",
      "updatedAt": "2026-12-02T08:12:00Z",
      "url": "https://pcm.example.test/hub/demandes/R-311"
    }
  ],
  "nextCursor": null
}
```

| Champ        | Type                                      | Règle                                                                                   |
| ------------ | ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `id`         | texte, 1 à 200                            | Identifiant stable.                                                                     |
| `subject`    | texte, 1 à 500                            | Objet de la demande.                                                                    |
| `status`     | `new`, `open`, `waiting`, `closed`        | `new` = pas encore prise en charge (plus urgente dans le hub).                          |
| `priority`   | `low`, `normal`, `high`, `urgent`         | Nouvelle demande notifiée à Alex : « À surveiller » si `urgent`, sinon « Information ». |
| `requester`  | `{ name, email }`, chacun texte ou `null` | Qui demande. Mettre `null` si l'application ne veut pas le transmettre.                 |
| `summary`    | texte brut, 2 000 au plus, ou `null`      | Résumé court, sans HTML.                                                                |
| `receivedAt` | instant ISO 8601                          | Arrivée de la demande.                                                                  |
| `updatedAt`  | instant ISO 8601                          | Dernière modification d'un des champs ci-dessus.                                        |
| `url`        | `http(s)://…` ou `null`                   | Lien direct vers la demande dans l'application.                                         |

## Pages et lecture des changements (`/tasks` et `/requests`)

| Paramètre      | Rôle                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `updatedSince` | Instant ISO 8601. Seulement les éléments dont `updatedAt >= updatedSince` (**inclusif**).        |
| `cursor`       | La valeur `nextCursor` de la page précédente ; texte opaque pour SYLAS (500 caractères au plus). |
| `limit`        | 1 à 500, 100 par défaut. SYLAS demande 200.                                                      |

Règles, toutes nécessaires pour que SYLAS ne perde rien :

1. **Sans `updatedSince`** (première lecture) : tout ce qui est ouvert, plus ce qui a été fermé dans les 30 derniers jours.
2. **Avec `updatedSince`** : tout ce qui a changé depuis, **fermé compris**, avec `>=` et jamais `>`. SYLAS passe la plus récente date qu'il a vue, moins une marge de 10 minutes : il relit donc volontairement quelques éléments déjà connus, sans effet de bord. Ainsi une modification validée en retard dans l'application (transaction longue, horloge un peu en arrière) est quand même rattrapée.
3. **Ordre stable** : trier par `updatedAt` puis `id`, croissants.
4. **Curseur « par clé »** : `nextCursor` désigne le dernier élément rendu (son `updatedAt` exact et son `id`), et la page suivante reprend strictement après lui. Un simple décalage (`OFFSET`) **perd des éléments** : si un élément de la page 1 change pendant la lecture, il passe en fin de liste et décale tous les autres d'un rang.
5. `nextCursor: null` sur la dernière page. SYLAS lit au plus 50 pages par passage (10 000 éléments) ; une lecture complète doit tenir en 5 minutes.
6. **Ne jamais supprimer** un élément que SYLAS a pu voir : le passer à `cancelled` (tâche) ou `closed` (demande), avec une nouvelle date. Sinon SYLAS le garde ouvert, puisqu'il ne lit que ce qui change.
7. `updatedAt` change à **chaque** modification d'un champ du contrat (titre, état, priorité, échéance, responsable…), y compris quand une fermeture arrive par `POST /close`.

## Indicateurs : `GET /metrics`

```json
{
  "metrics": [
    { "key": "clubs.active", "label": "Clubs actifs", "value": 18, "unit": null, "period": "ce mois-ci", "trend": "up" },
    { "key": "requests.open", "label": "Demandes ouvertes", "value": 4, "unit": null, "period": null, "trend": "flat" }
  ],
  "generatedAt": "2026-12-02T09:35:00Z"
}
```

- 50 indicateurs au plus. `key` : stable, `[a-z0-9_.-]`, 60 caractères au plus. `value` : un nombre. `unit` : court (`€`, `%`) ou `null`. `period` : « ce mois-ci », « 30 jours »… ou `null`. `trend` : `up`, `down`, `flat` ou `null`.
- SYLAS **remplace** tous les indicateurs de l'application à chaque lecture : un indicateur qui n'est plus rendu disparaît.
- Des totaux seulement, jamais une donnée sur une personne.

### Indicateurs du club (facultatifs, plan unique 31)

Une application qui gère un club (Parasport Manager pour Tigerstorm) peut envoyer ces clés. SYLAS les montre dans la fenêtre du club : en-tête « Championnat » et ligne « Le club · saison ». Sans elles, la fenêtre dit « pas encore envoyé » ; SYLAS n'invente rien.

| `key`                | Ce que c'est                       | Exemple de `label`             | `unit` |
| -------------------- | ---------------------------------- | ------------------------------ | ------ |
| `club.players`       | Joueurs actifs                     | « Joueurs actifs »             | `null` |
| `club.coaches`       | Coachs actifs                      | « Coachs actifs »              | `null` |
| `club.matches`       | Matchs joués, saison en cours      | « Matchs joués »               | `null` |
| `club.attendance`    | Présence aux entraînements         | « Présence aux entraînements » | `%`    |
| `club.ranking`       | Place au classement du championnat | « Classement »                 | `null` |
| `club.ranking_teams` | Nombre d'équipes du championnat    | « Équipes »                    | `null` |

La saison sportive va de septembre à août ; `period` peut le rappeler (« saison »). Ce sont des totaux, jamais une donnée sur une personne.

### Indicateurs d'une application vendue (facultatifs, plan unique 33)

Une application comme Prêt peut envoyer ces clés. SYLAS les montre dans la fenêtre du projet : les cases « Unités clientes », « Propriétaires inscrits » et « Réservations de lieux » (avec leur évolution sur 7 jours, 1 mois, 1 an, à partir des relevés quotidiens), et le panneau « Propriétaires de lieux ». Sans elles, chaque case dit « pas envoyé » ; SYLAS n'invente rien.

| `key`               | Ce que c'est                                    | Exemple de `label`         | `unit` |
| ------------------- | ----------------------------------------------- | -------------------------- | ------ |
| `units.active`      | Unités clientes actives                         | « Unités clientes »        | `null` |
| `owners.registered` | Propriétaires de lieux inscrits                 | « Propriétaires inscrits » | `null` |
| `owners.with_venue` | Propriétaires avec au moins un lieu publié      | « Avec un lieu publié »    | `null` |
| `venues.published`  | Lieux publiés                                   | « Lieux publiés »          | `null` |
| `bookings.month`    | Réservations de lieux, mois en cours            | « Réservations de lieux »  | `null` |
| `commissions.month` | Commission de location encaissée, mois en cours | « Commission encaissée »   | `€`    |

Ce sont des totaux, jamais une donnée sur une personne.

**Ce que le contrat n'expose pas** (la fenêtre le dit, SYLAS ne le devine pas) :

- le **type** d'une demande d'aide (bug, question, idée) : `GET /requests` n'a pas de champ pour lui. SYLAS montre la priorité et l'arrivée (application ou mail) ;
- l'**état en ligne** de l'application et son **dernier déploiement** : SYLAS montre l'état de sa propre lecture (réussie, en panne) et, si le dépôt est suivi par le connecteur GitHub, la dernière version publiée ;
- les **revenus** : ils ne viennent pas de l'application mais de Finances (le budget d'Actual rangé sous le projet), où « Abonnements » et « Commissions » se reconnaissent au nom de la catégorie ;
- les **factures impayées** : ni le contrat ni Actual n'en tiennent la liste ; un rappel de relance reste une tâche (dans l'application ou dans SYLAS) qui garde sa source.

Ajouter l'un de ces champs demande une nouvelle version du contrat, décidée avec Alex : aucune route n'est supposée exister.

## Fermer une tâche : `POST /tasks/{id}/close`

SYLAS n'appelle cette route qu'**après la validation d'Alex** : son clic sur « Fermer dans l'app » dans le méga hub, ou l'acceptation d'une proposition de l'assistant. `{id}` est l'`id` de la tâche, encodé pour l'adresse (`CONTRACT_PATHS.closeTask`).

```json
{ "requestId": "0b4b8c3e-6f0e-4d5b-9b9a-2f1f6c1b2a3d", "note": null }
```

| Cas                                                    | Réponse attendue                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Tâche ouverte                                          | La fermer (`done`), nouvelle date `updatedAt`, **200** `{ "ok": true, "task": {…} }` |
| Tâche déjà fermée                                      | **200** avec son état actuel, sans la modifier                                       |
| Même `requestId` déjà traité (réponse perdue, rejouée) | **200** avec **la même réponse** que la première fois, sans rien refaire             |
| Tâche inconnue                                         | **404** : SYLAS abandonne la fermeture et retire la demande                          |
| Corps invalide (`requestId` absent ou pas un UUID)     | **400**                                                                              |
| Application en maintenance                             | **503** : SYLAS réessaie                                                             |

- **Idempotence** : garder chaque `requestId` traité et sa réponse au moins **7 jours**. SYLAS tente une fermeture 5 fois au plus, espacées de 1, 5, 15 puis 60 minutes (environ 1 h 30), puis prévient Alex. Une nouvelle demande d'Alex porte un nouveau `requestId`.
- `note` (facultatif, 500 caractères au plus) : SYLAS n'en envoie pas en v1.0 ; l'accepter si présent.
- L'application inscrit la fermeture dans son propre journal d'audit, avec pour auteur « SYLAS (clé <nom de la clé>) ».

## Erreurs

Toute erreur répond `{ "error": { "code": "…", "message": "…" } }` (`errorSchema`), sans donnée personnelle ni secret dans le message.

| Statut | `code` conseillé                | Quand                                 | Réaction de SYLAS                                                         |
| ------ | ------------------------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| 400    | `invalid_query`, `invalid_body` | Paramètre ou corps invalide           | Erreur notée sur le connecteur                                            |
| 401    | `unauthorized`                  | Clé absente, inconnue ou révoquée     | Connecteur « À réautoriser », Alex prévenu (nouvelle clé à créer)         |
| 403    | `forbidden`                     | Clé valable mais sans droit           | Comme 401                                                                 |
| 404    | `not_found`                     | Route ou tâche inconnue               | Route : erreur « route inconnue du contrat » ; fermeture : abandonnée     |
| 429    | `rate_limited`                  | Trop d'appels (en-tête `Retry-After`) | Attend `Retry-After` (30 s au plus), 3 essais en tout                     |
| 5xx    | `unavailable`, `internal`       | Panne, maintenance                    | 3 essais par lecture ; puis erreur notée, nouvel essai au passage suivant |

Une lecture est enregistrée en entier ou pas du tout : si une page échoue, SYLAS ne garde rien de ce passage et recommence au suivant. Après 3 échecs d'affilée, la santé du système le signale à Alex. Une application en panne ne bloque rien d'autre : ses tâches restent affichées avec leur dernière lecture.

## Données : ce que SYLAS en fait

- **Gardé dans SYLAS** (base PostgreSQL du NAS, sauvegardes chiffrées) : tâches (titre, état, priorité, échéance, lien, responsable, groupe), demandes (objet, résumé, demandeur, état, priorité, dates, lien), indicateurs. Une copie de travail, rafraîchie toutes les 5 minutes ; les données restent chez l'application.
- **Montré à Alex** : le méga hub, la recherche ⌘K, les liens entre éléments, le cockpit.
- **Envoyé à Claude** (l'IA de SYLAS, [ADR 0017](../../docs/decisions/0017-ia-claude.md)) : pour le point hebdo du lundi, les nombres par application, les indicateurs et les titres des 5 éléments les plus urgents ; pour l'assistant, quand Alex lui pose la question, les titres, priorités et échéances. Jamais le demandeur ni le résumé d'une demande. Tout passe par le masquage de SYLAS (IBAN, cartes, numéros nationaux).
- **Contenu non fiable** : SYLAS traite titres et résumés comme du texte venu de l'extérieur. Ils sont encadrés avant d'aller à Claude, et l'assistant qui les lit n'a aucun outil d'action pour la suite de sa réponse (protection contre l'injection de prompt).
- Donc, côté application : **pas de donnée de santé, de numéro d'identité ni de donnée bancaire** dans les titres, objets et résumés. Préférer « Valider le certificat médical de J. » à son contenu.

## Versions

- Une version **1.x** n'ajoute que des champs ou des capacités **facultatifs**. Un client 1.0 ignore ce qu'il ne connaît pas (les schémas Zod retirent les champs inconnus).
- Un changement incompatible (champ retiré, renommé, rendu obligatoire, sens changé) ouvre **`/api/sylas/v2`**. Les deux versions sont servies le temps que SYLAS suive.
- **Faire évoluer le contrat** : d'abord ici (`contrat.ts`, `CONTRACT_VERSION`, ce README, une ADR si la règle change), dans une pull request de SYLAS ; ensuite la copie dans chaque application.

## Implémenter le contrat dans une application

**Avec un agent de code** (Claude Code…) dans le dépôt de l'application : lui coller [PROMPT-APPLICATION.md](PROMPT-APPLICATION.md), après y avoir remplacé le nom et l'identifiant de l'application. Le prompt contient tout le contrat et les règles ci-dessous ; un test vérifie que sa copie du contrat reste celle de `contrat.ts`.

Pas à pas, pour une application Next.js + PostgreSQL comme Powerchair Manager. Rien n'impose ce cadre : n'importe quel serveur HTTPS qui respecte les routes convient.

1. **Copier `contrat.ts`** dans l'application (par exemple `src/lib/sylas/contrat.ts`), avec en tête : `// Copie de packages/contrat-sylas/contrat.ts v1.0 (dépôt SYLAS) — ne pas modifier ici.` Seule dépendance : `zod` 4.
2. **Table des clés**, par une migration :

   ```sql
   CREATE TABLE sylas_api_keys (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     label text NOT NULL,
     key_hash text NOT NULL UNIQUE,        -- SHA-256 hexadécimal, jamais la clé
     created_by uuid NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     last_used_at timestamptz,
     revoked_at timestamptz
   );
   CREATE TABLE sylas_close_requests (    -- idempotence des fermetures
     request_id uuid PRIMARY KEY,
     task_id text NOT NULL,
     response jsonb NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   ```

3. **Créer et vérifier les clés** :

   ```ts
   import { createHash, randomBytes } from "node:crypto";
   import { API_KEY_PATTERN } from "./contrat";

   export function newSylasKey(): { key: string; hash: string } {
     const key = `sylas_app_${randomBytes(32).toString("base64url")}`; // 43 caractères
     return { key, hash: keyHash(key) };
   }

   export function keyHash(key: string): string {
     return createHash("sha256").update(key, "utf8").digest("hex");
   }

   /** Renvoie la clé reconnue, ou null : la route répond alors 401. */
   export async function findSylasKey(db: Queryable, header: string | null) {
     const key = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
     if (!API_KEY_PATTERN.test(key)) return null;
     const { rows } = await db.query(
       `UPDATE sylas_api_keys SET last_used_at = now()
         WHERE key_hash = $1 AND revoked_at IS NULL RETURNING id, label`,
       [keyHash(key)],
     );
     return rows[0] ?? null;
   }
   ```

4. **Écran d'administration** (réservé à l'administrateur, avec ré-authentification si l'application en a) : créer une clé (affichée une seule fois), lister (nom, création, dernier usage), révoquer. Créer et révoquer s'inscrivent dans l'audit, sans la clé.
5. **Les cinq routes**, minces : clé → paramètres validés → lecture → **validation de la réponse avec le schéma du contrat** avant de l'envoyer. Un écart fait alors échouer les tests de l'application, pas la lecture de SYLAS.

   ```ts
   // src/app/api/sylas/v1/tasks/route.ts
   import { taskPageSchema } from "@/lib/sylas/contrat";

   export async function GET(request: Request) {
     const key = await findSylasKey(db, request.headers.get("authorization"));
     if (!key) return Response.json({ error: { code: "unauthorized", message: "clé SYLAS invalide" } }, { status: 401 });
     const query = parsePageQuery(new URL(request.url).searchParams); // 400 si invalide
     const page = await listTasksForSylas(db, query);
     return Response.json(taskPageSchema.parse(page), { headers: { "cache-control": "no-store" } });
   }
   ```

6. **Lecture par pages avec curseur « par clé »** (règles 2 à 4 plus haut). Le curseur garde la valeur exacte de la base (microsecondes comprises) :

   ```sql
   SELECT id, title, status, priority, due_on, url, assignee, group_label,
          updated_at, updated_at::text AS cursor_at
     FROM tasks
    WHERE ($1::timestamptz IS NULL OR updated_at >= $1)          -- updatedSince, inclusif
      AND ($1::timestamptz IS NOT NULL OR status NOT IN ('done', 'cancelled')
           OR updated_at >= now() - interval '30 days')          -- première lecture
      AND ($2::timestamptz IS NULL OR (updated_at, id) > ($2, $3)) -- curseur
    ORDER BY updated_at, id
    LIMIT $4 + 1                                                 -- une de plus : y a-t-il une suite ?
   ```

   `nextCursor` = base64url de `{"u": cursor_at, "i": id}` du dernier élément rendu, si la requête a trouvé `limit + 1` lignes ; sinon `null`. Un curseur illisible répond 400.

7. **Correspondances** : traduire les états et priorités de l'application vers ceux du contrat (un tableau dans le code, testé), et les dates en ISO 8601 (`toISOString()`), les échéances en `AAAA-MM-JJ`.
8. **Fermeture idempotente**, dans une seule transaction : chercher `request_id` dans `sylas_close_requests` (trouvé → renvoyer la réponse gardée) ; sinon verrouiller la tâche, la fermer si elle est ouverte, construire la réponse, l'enregistrer avec `request_id`, auditer. Effacer les `request_id` de plus de 7 jours (tâche de ménage).
9. **Tests** de l'application, au minimum :
   - 401 sans clé, avec une clé mal formée, inconnue, révoquée ;
   - chaque réponse valide pour son schéma (`schema.parse`) ;
   - première lecture (ouvert + fermé récent), lecture avec `updatedSince` inclusive, pages enchaînées par `nextCursor` sans perte ni doublon **même si un élément change entre deux pages** ;
   - fermeture : ouverte → fermée ; déjà fermée → 200 sans changement ; même `requestId` rejoué → même réponse, une seule fermeture ; tâche inconnue → 404 ; corps invalide → 400 ;
   - la clé n'apparaît dans aucun journal ni dans l'audit.
10. **Donner la clé à Alex** : [runbook « brancher une application »](../../docs/runbooks/brancher-une-app.md).

### Essayer à la main

```bash
read -rs SYLAS_KEY     # coller la clé : elle ne s'affiche pas et ne va pas dans l'historique
curl -fsS -H "Authorization: Bearer $SYLAS_KEY" https://pcm.example.test/api/sylas/v1/info
curl -fsS -H "Authorization: Bearer $SYLAS_KEY" "https://pcm.example.test/api/sylas/v1/tasks?limit=2"
unset SYLAS_KEY
```

Puis, dans SYLAS : Réglages › Méga hub › **Brancher une application**. SYLAS essaie la clé avant de l'enregistrer, puis lit l'application dans la minute ; une réponse hors contrat est signalée avec le champ en cause dans **Connecteurs**.

## Implémentations

| Application                  | Où                                                                                                                                                                        | Remarque                                                                                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fausse application des tests | [`tests/support/fake-app.ts`](../../tests/support/fake-app.ts) (dépôt SYLAS)                                                                                              | Les cinq routes en 150 lignes, réponses validées par les schémas. Curseur par décalage : acceptable pour un faux en mémoire, pas pour une vraie application (règle 4).                                                                                                                        |
| Powerchair Manager           | dépôt `Alex230523/Powerchair-Manager`, `src/domains/sylas/` et `src/app/api/sylas/v1/` ([pull request n° 174](https://github.com/Alex230523/Powerchair-Manager/pull/174)) | Première application branchée (lot 02). **Lecture seule** (`tasks`, `requests`, `metrics`) : tâches = le « À faire » de sa console (une par règle et par organisation), demandes = ses tickets de support (sans messages ni e-mails) ; curseur par clé, `updated_at` tenu par un déclencheur. |
| Prêt, Volte                  | à venir                                                                                                                                                                   |                                                                                                                                                                                                                                                                                               |

Côté SYLAS, le contrat est consommé par [`src/connectors/sylas-contract/client.ts`](../../src/connectors/sylas-contract/client.ts) (appels, pages, validation) et [`src/connectors/sylas-contract.ts`](../../src/connectors/sylas-contract.ts) (connecteur : lecture toutes les 5 minutes, marge de relecture, fermetures).
