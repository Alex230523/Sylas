# Prompt : brancher une application au méga hub de SYLAS

À coller tel quel dans l'agent de code (Claude Code…) qui travaille sur le dépôt d'une application d'Alex (Prêt, Volte, toute future application). Il contient tout le contrat : l'agent n'a pas besoin du dépôt SYLAS. Remplacer `[APPLICATION]` (nom affiché) et `[identifiant]` (`pret`, `volte`…) avant de l'envoyer. Powerchair Manager l'a déjà : voir [son implémentation](https://github.com/Alex230523/Powerchair-Manager/pull/174).

Ce fichier recopie `contrat.ts` en fin de prompt ; `tests/unit/contrat-prompt.test.ts` vérifie que la copie est à jour.

---

# Mission : brancher [APPLICATION] au méga hub de SYLAS (contrat SYLAS v1.0)

## Contexte

- **SYLAS** est le système de gestion personnelle d'Alex, hébergé sur son NAS. Son **méga hub** rassemble, dans une seule liste, les tâches, les demandes des utilisateurs et les indicateurs de toutes ses applications (Powerchair Manager, Prêt, Volte…).
- Il les lit par une petite API standard : le **contrat SYLAS v1.0**, recopié en fin de ce message. **SYLAS va chercher**, toutes les 5 minutes ; l'application n'envoie jamais rien (le NAS n'accepte aucune connexion entrante).
- **Ta mission** : implémenter ce contrat dans [APPLICATION], plus l'écran d'administration qui crée la **clé de SYLAS** : c'est le « lien » qu'Alex collera dans SYLAS pour brancher l'application.
- Une implémentation complète existe, dans un dépôt public : Powerchair Manager, pull request <https://github.com/Alex230523/Powerchair-Manager/pull/174> (`src/domains/sylas/`, `src/lib/sylas-api.ts`, `src/app/api/sylas/v1/`, `tests/integration/sylas.integration.ts`). Lis-la pour t'en inspirer, sans la recopier : la pile et les règles de ce dépôt-ci passent avant.

## Avant d'écrire du code

1. Lis les règles du dépôt (`CLAUDE.md`, `AGENTS.md`, `README`, `CONTRIBUTING`) et suis-les. Pour toute convention (branches, commits, journal, langue, textes d'interface, tests), elles passent avant ce message.
2. Repère : la pile (framework, ORM, base, version de Zod), l'espace d'administration de la plateforme et qui y est « propriétaire », le journal d'audit, la limitation de débit, le masquage des secrets dans les journaux.
3. Propose à Alex, en quelques lignes, ce que SYLAS lira, et attends son accord si ce n'est pas évident :
   - **tâches** : ce que l'**équipe de la plateforme** doit faire (pas les tâches de ses clients ni de leurs membres) ;
   - **demandes** : les demandes des utilisateurs adressées à l'équipe (support, accès, bug, idée) ;
   - **indicateurs** : 5 à 12 chiffres de pilotage, des totaux seulement ;
   - **fermer une tâche depuis SYLAS** (capacité `close_task`) : seulement si l'interface sait déjà le faire par un bouton ; sinon, lecture seule.

## Ce qu'il faut livrer

### 1. Le contrat

- Copie le fichier `contrat.ts` de la fin de ce message **tel quel** (par exemple `src/lib/sylas/contrat.ts`), avec en tête : `// COPIE de packages/contrat-sylas/contrat.ts v1.0 (dépôt SYLAS) : ne pas modifier ici.`
- **Seule adaptation permise : l'import de Zod.** Le contrat utilise l'API de Zod 4 (`z.url()`, `z.iso.date()`, `z.iso.datetime()`, `z.uuid()`). Avec Zod 4 : `import { z } from "zod"`. Avec Zod 3.25 ou plus récent : `import { z } from "zod/v4"`. Avec un Zod plus ancien : mets Zod à jour et dis pourquoi dans la pull request.
- Valide **chaque réponse** avec le schéma du contrat juste avant de l'envoyer : un écart fait échouer les tests de l'application, pas la lecture de SYLAS.

### 2. La clé de SYLAS (le « lien »)

- Forme : `sylas_app_` suivi de 32 octets aléatoires en base64url, soit 43 caractères (`API_KEY_PATTERN`).
- Créée par un **propriétaire** de la plateforme, dans l'administration (une carte « Brancher SYLAS (méga hub) »). Montrée **une seule fois**, avec un bouton « Copier ». Seule son empreinte SHA-256 (hexadécimale) est gardée. Liste des clés (nom, créée par, nombre d'appels, dernier appel) et révocation. Plusieurs clés actives possibles, pour en changer sans coupure.
- La carte affiche aussi **l'adresse à donner à SYLAS** : l'adresse de base de l'application qui sert les routes, sans `/api/…`.
- Création et révocation écrites dans le journal d'audit de la plateforme, jamais la clé.
- Une clé ne vaut que tant que la personne qui l'a créée est encore propriétaire et active. Retirer quelqu'un révoque ses clés.
- 60 appels par minute et par clé. Si l'application compte déjà les appels par adresse IP, compte aussi ceux-ci, avant de lire la clé.
- Si l'application masque des motifs de secrets dans ses journaux ou les cherche dans le dépôt, ajoute `sylas_app_…`.

### 3. Les routes, sous `<base>/api/sylas/v1`

| Méthode | Chemin              | Capacité     | Réponse                                       |
| ------- | ------------------- | ------------ | --------------------------------------------- |
| GET     | `/info`             | aucune       | `infoSchema`                                  |
| GET     | `/tasks`            | `tasks`      | `taskPageSchema` : `{ items, nextCursor }`    |
| GET     | `/requests`         | `requests`   | `requestPageSchema` : `{ items, nextCursor }` |
| GET     | `/metrics`          | `metrics`    | `metricsSchema` : `{ metrics, generatedAt }`  |
| POST    | `/tasks/{id}/close` | `close_task` | `closeTaskResponseSchema` : `{ ok, task }`    |

- **Clé Bearer seulement** : `Authorization: Bearer sylas_app_…`. Jamais la session ni un cookie. `Cache-Control: no-store`. Pas de CORS.
- Erreurs : `{ "error": { "code": "…", "message": "…" } }`, sans détail interne. 400 `invalid_query` ou `invalid_body`, 401 `unauthorized` (avec `WWW-Authenticate: Bearer`), 403 `forbidden`, 404 `not_found`, 429 `rate_limited` (avec `Retry-After`), 500 ou 503.
- `/info` : `contract` « 1.0 », `app.id` **« [identifiant] »** (stable : SYLAS refuse une adresse qui change d'identifiant), `app.name` « [APPLICATION] », `app.url` l'adresse de l'application pour Alex, `capabilities` ce qui est **vraiment** implémenté.

### 4. Lire par pages sans rien perdre (`/tasks` et `/requests`)

1. **Sans `updatedSince`** (première lecture) : tout ce qui est ouvert, plus ce qui a été fermé dans les 30 derniers jours.
2. **Avec `updatedSince`** : tout ce qui a changé depuis, **fermé compris**, avec `>=` (inclusif), jamais `>`. SYLAS relit volontairement les 10 dernières minutes : relire un élément ne doit rien changer.
3. **Tri** par `updatedAt` puis `id`, croissants. **Curseur « par clé »** : `nextCursor` désigne le dernier élément rendu (son `updatedAt` exact et son `id`, encodés en base64url) ; la page suivante reprend **strictement après**. **Jamais d'`OFFSET`** : si un élément change pendant la lecture, il passe en fin de liste et décalerait tous les autres d'un rang.
4. `limit` de 1 à 500, 100 par défaut ; SYLAS demande 200. `nextCursor: null` sur la dernière page. Un paramètre invalide répond 400.
5. **Ne jamais supprimer** un élément que SYLAS a pu voir : le passer à `cancelled` (tâche) ou `closed` (demande), avec une nouvelle date. S'il existe une suppression, remplace-la par un effacement doux, ou garde une trace qui se lit comme « annulée ».
6. `updatedAt` change à **chaque** modification d'un champ du contrat (titre, état, priorité, échéance, responsable…). Fais-le tenir par la base ou l'ORM (déclencheur, `@updatedAt`), pas à la main dans chaque action. Ajoute la colonne là où elle manque.

### 5. Ce qui sort, et ce qui ne sort jamais

- Ce que SYLAS lit est copié sur le NAS d'Alex, et les titres des éléments les plus urgents peuvent passer à Claude (l'IA de SYLAS, après masquage). Envoie le **minimum**.
- **Jamais** : le corps d'un message ou d'une demande, une réponse, une note interne, une capture d'écran, une adresse e-mail (`requester.email` vaut toujours `null`), un téléphone, une donnée de santé, une donnée sur un enfant ou un mineur, une donnée bancaire, un secret.
- Titres : ce que l'équipe lit dans sa propre file. Si un titre peut contenir des données sensibles (une demande RGPD, une plainte qui nomme un enfant…), remplace-le par un libellé générique.
- `requester.name` : l'adulte qui écrit, ou `null`.
- `summary` : un résumé **construit** par toi (catégorie, organisation…), jamais le texte de l'utilisateur.
- Indicateurs : des totaux, jamais une donnée sur une personne.

### 6. Fermer une tâche (seulement avec `close_task`)

- `POST /tasks/{id}/close`, corps `{ "requestId": "<uuid>", "note": null }`. SYLAS ne l'appelle qu'**après la validation d'Alex**.
- Appelle **la même fonction serveur** que le bouton de l'interface (un seul chemin, la même règle pour une tâche récurrente), dans une transaction.
- Tâche ouverte : la fermer, 200 `{ "ok": true, "task": … }` avec sa nouvelle date. Déjà fermée : 200 avec son état actuel. **Même `requestId` rejoué : la même réponse, sans rien refaire** (garde chaque `requestId` et sa réponse au moins 7 jours). Inconnue : 404. Corps invalide : 400.
- Écrit au journal d'audit, avec pour auteur « SYLAS (clé <nom de la clé>) ».

### 7. Tests

- 401 : sans clé, clé mal formée, inconnue, révoquée, créateur retiré. 429 au-delà de 60 appels par minute.
- Chaque réponse valide pour son schéma.
- Première lecture (ouvert et fermé récent), `updatedSince` inclusif, pages enchaînées sans perte ni doublon **même quand un élément change entre deux pages** : c'est le test qui prouve l'absence d'`OFFSET`.
- Un élément réglé ou supprimé dans l'application se lit ensuite comme fermé ou annulé.
- Aucun corps de message, aucune adresse e-mail, aucune donnée sensible dans les réponses.
- Clés : réservées aux propriétaires, secret montré une seule fois, jamais dans un journal.
- Avec `close_task` : fermeture, tâche déjà fermée, même `requestId` rejoué (une seule fermeture), tâche inconnue.
- Parcours d'interface : créer la clé, la lire une fois, appeler `/info` avec la clé (200) et sans (401).

### 8. Documentation et livraison

- La documentation que demandent les règles du dépôt (note d'évolution, README du module, journal…).
- Une branche, une pull request vers `main`, CI verte.
- Dans la description de la pull request : où créer la clé, l'adresse à donner à SYLAS, ce que SYLAS lit et ce qu'il ne lit pas.

## Ensuite, pour Alex

1. Fusionner et déployer.
2. Administration de [APPLICATION] › « Brancher SYLAS » › **Créer une clé SYLAS** › la copier dans Bitwarden.
3. SYLAS › Réglages › Méga hub › **Brancher une application** : l'adresse et la clé. SYLAS essaie la clé avant de l'enregistrer, puis lit l'application toutes les 5 minutes.

## Le contrat : `packages/contrat-sylas/contrat.ts` v1.0

<!-- contrat:début -->

```ts
/**
 * Contrat SYLAS, version 1.0 — la petite API standard qu'une application
 * d'Alex (Powerchair Manager, Prêt, Volte…) expose pour rejoindre le méga hub.
 *
 * SOURCE DE VÉRITÉ : ce fichier (schémas Zod). Il est COPIÉ tel quel dans
 * chaque application (en tête : « copie de packages/contrat-sylas/contrat.ts
 * vX.Y — ne pas modifier ici ») ; la spécification lisible est dans README.md.
 *
 * Règles du contrat :
 * - SYLAS va chercher, l'application ne pousse rien ;
 * - toutes les routes sont sous <base>/api/sylas/v1, en HTTPS, protégées par
 *   `Authorization: Bearer <clé>` : une clé propre à SYLAS, créée dans
 *   l'application, qui n'en garde que l'empreinte SHA-256 ;
 * - noms de champs en anglais, dates ISO 8601 (UTC), dates de calendrier AAAA-MM-JJ ;
 * - une version 1.x n'ajoute que des champs ou des capacités facultatifs :
 *   un client 1.0 ignore ce qu'il ne connaît pas.
 *
 * Dépendance unique : zod (version 4).
 */
import { z } from "zod";

export const CONTRACT_VERSION = "1.0";

/** Chemins, relatifs à <base>/api/sylas/v1. */
export const CONTRACT_PATHS = {
  info: "/info",
  tasks: "/tasks",
  requests: "/requests",
  metrics: "/metrics",
  closeTask: (taskId: string) => `/tasks/${encodeURIComponent(taskId)}/close`,
} as const;

export const CAPABILITIES = ["tasks", "requests", "metrics", "close_task"] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const TASK_STATUSES = ["open", "in_progress", "waiting", "done", "cancelled"] as const;
export const REQUEST_STATUSES = ["new", "open", "waiting", "closed"] as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

/** Clé d'accès de SYLAS : « sylas_app_ » + 32 octets aléatoires en base64url. */
export const API_KEY_PATTERN = /^sylas_app_[A-Za-z0-9_-]{43}$/;

const id = z.string().min(1).max(200);
const httpUrl = z.url().refine((v) => /^https?:\/\//.test(v), "adresse http(s) attendue");

/** GET /info — présentation de l'application et de ce qu'elle sait faire. */
export const infoSchema = z.object({
  contract: z.string().regex(/^1\.\d+$/, "version 1.x du contrat attendue"),
  app: z.object({
    // Identifiant court et stable (powerchair-manager, pret, volte…).
    id: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .max(60),
    name: z.string().min(1).max(80),
    version: z.string().max(40).nullable().optional(),
    // Adresse de l'application pour Alex (« ouvrir dans l'app »).
    url: httpUrl,
  }),
  capabilities: z.array(z.enum(CAPABILITIES)),
});
export type Info = z.infer<typeof infoSchema>;

/** Une tâche du hub de gestion de l'application. */
export const taskSchema = z.object({
  id,
  title: z.string().min(1).max(500),
  status: z.enum(TASK_STATUSES),
  priority: z.enum(PRIORITIES),
  dueOn: z.iso.date().nullable(),
  url: httpUrl.nullable(),
  assignee: z.string().max(200).nullable(),
  // Regroupement côté application : club, client, équipe…
  group: z.string().max(200).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Task = z.infer<typeof taskSchema>;

/** Une demande d'un utilisateur de l'application (support, accès, bug…). */
export const requestSchema = z.object({
  id,
  subject: z.string().min(1).max(500),
  status: z.enum(REQUEST_STATUSES),
  priority: z.enum(PRIORITIES),
  requester: z.object({ name: z.string().max(200).nullable(), email: z.string().max(320).nullable() }),
  summary: z.string().max(2000).nullable(),
  receivedAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  url: httpUrl.nullable(),
});
export type Request = z.infer<typeof requestSchema>;

/**
 * Page d'une liste (GET /tasks, GET /requests). Paramètres de requête :
 * - `updatedSince` (ISO 8601) : seulement ce qui a changé depuis ; sans lui,
 *   tout ce qui est ouvert, plus ce qui a été fermé dans les 30 derniers jours ;
 * - `cursor` : la valeur `nextCursor` de la page précédente ;
 * - `limit` : 1 à 500 (100 par défaut).
 */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item).max(500), nextCursor: z.string().min(1).max(500).nullable() });
}
export const taskPageSchema = pageSchema(taskSchema);
export const requestPageSchema = pageSchema(requestSchema);

/** GET /metrics — indicateurs de l'application. */
export const metricSchema = z.object({
  key: z.string().regex(/^[a-z0-9_.-]{1,60}$/),
  label: z.string().min(1).max(120),
  value: z.number().finite(),
  unit: z.string().max(20).nullable(),
  // « ce mois-ci », « 30 jours »…
  period: z.string().max(40).nullable(),
  trend: z.enum(["up", "down", "flat"]).nullable(),
});
export const metricsSchema = z.object({ metrics: z.array(metricSchema).max(50), generatedAt: z.iso.datetime({ offset: true }) });
export type Metric = z.infer<typeof metricSchema>;

/**
 * POST /tasks/{id}/close — ferme une tâche, APRÈS validation d'Alex dans SYLAS.
 * `requestId` rend l'appel idempotent : rejoué avec la même valeur, il ne
 * ferme pas deux fois et renvoie la même réponse. Une tâche déjà fermée
 * répond 200 avec son état actuel.
 */
export const closeTaskBodySchema = z.object({ requestId: z.uuid(), note: z.string().max(500).nullable().optional() });
export const closeTaskResponseSchema = z.object({ ok: z.literal(true), task: taskSchema });

/** Toute erreur : { error: { code, message } } avec le statut HTTP adapté (401, 403, 404, 429, 500). */
export const errorSchema = z.object({ error: z.object({ code: z.string().max(60), message: z.string().max(500) }) });
```

<!-- contrat:fin -->
