import { z } from "zod";
import { createBearerFetch } from "./http-json";
import type { ConnectorDefinition } from "./types";

/**
 * Connecteur « GitHub » (méga hub, activité des dépôts d'Alex), en lecture
 * seule : commits de la branche par défaut, pull requests, issues, versions
 * et exécutions de CI en échec. Un jeton GitHub « fine-grained » en lecture
 * seule suffit (Contents, Pull requests, Issues, Actions : Read-only).
 * Toutes les 30 minutes ; l'activité de plus de 60 jours est oubliée.
 */
export const GITHUB_API = "https://api.github.com";
const KEEP_DAYS = 60;

export const githubConfigSchema = z.object({
  repos: z
    .array(z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "format propriétaire/dépôt"))
    .min(1)
    .max(20)
    .transform((list) => [...new Set(list)]),
});
export const githubSecretsSchema = z.object({ token: z.string().min(20).max(300) });

type Config = z.infer<typeof githubConfigSchema>;
type Secrets = z.infer<typeof githubSecretsSchema>;

type Commit = {
  sha: string;
  html_url: string;
  commit: { message: string; author?: { name?: string; date?: string } | null };
  author?: { login?: string } | null;
};
type Pull = {
  number: number;
  title: string;
  html_url: string;
  state: string;
  merged_at?: string | null;
  updated_at: string;
  user?: { login?: string } | null;
};
type Issue = Pull & { pull_request?: unknown };
type Release = {
  id: number;
  name?: string | null;
  tag_name: string;
  html_url: string;
  published_at?: string | null;
  author?: { login?: string } | null;
};
type Run = {
  id: number;
  name?: string | null;
  display_title?: string | null;
  html_url: string;
  conclusion?: string | null;
  created_at: string;
  head_branch?: string | null;
};

export type GithubDeps = { baseUrl?: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> };

export function githubConnector(deps: GithubDeps = {}): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "github",
    module: "mega-hub",
    label: "GitHub",
    description: "Activité des dépôts d'Alex (commits, pull requests, issues, versions, CI en échec), en lecture seule.",
    configSchema: githubConfigSchema,
    secretsSchema: githubSecretsSchema,
    defaultIntervalMinutes: 30,

    async sync(ctx) {
      const request = createBearerFetch({
        baseUrl: deps.baseUrl ?? GITHUB_API,
        service: "GitHub",
        authHint: "crée un nouveau jeton et colle-le dans Réglages › Applications",
        fetch: deps.fetch,
        sleep: deps.sleep,
        signal: ctx.signal,
        getToken: async () => ctx.secrets.token,
      });
      const headers = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
      const get = async <T>(path: string): Promise<T[]> => {
        const { status, data } = await request<T[]>(path, { headers });
        return status === 404 || !Array.isArray(data) ? [] : data;
      };
      const since = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
      let created = 0;
      const save = async (
        repo: string,
        kind: string,
        remoteId: string,
        title: string,
        url: string,
        author: string | null,
        state: string | null,
        at: string,
      ) => {
        const result = await ctx.client.query(
          `INSERT INTO github_activity (connector_id, repo, kind, remote_id, title, url, author, state, occurred_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (connector_id, repo, kind, remote_id) DO UPDATE SET title = EXCLUDED.title, state = EXCLUDED.state, occurred_at = EXCLUDED.occurred_at
           RETURNING (xmax = 0) AS inserted`,
          [ctx.connectorId, repo, kind, remoteId, title.slice(0, 500), url, author, state, new Date(at)],
        );
        if (result.rows[0]?.inserted) created++;
      };
      for (const repo of ctx.config.repos) {
        for (const c of await get<Commit>(`/repos/${repo}/commits?since=${encodeURIComponent(since)}&per_page=30`)) {
          await save(
            repo,
            "commit",
            c.sha,
            c.commit.message.split("\n")[0] ?? c.sha,
            c.html_url,
            c.author?.login ?? c.commit.author?.name ?? null,
            null,
            c.commit.author?.date ?? new Date().toISOString(),
          );
        }
        for (const p of await get<Pull>(`/repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=20`)) {
          await save(
            repo,
            "pull_request",
            String(p.number),
            `#${p.number} ${p.title}`,
            p.html_url,
            p.user?.login ?? null,
            p.merged_at ? "merged" : p.state,
            p.updated_at,
          );
        }
        for (const i of await get<Issue>(`/repos/${repo}/issues?state=all&since=${encodeURIComponent(since)}&per_page=20`)) {
          if (i.pull_request) continue;
          await save(repo, "issue", String(i.number), `#${i.number} ${i.title}`, i.html_url, i.user?.login ?? null, i.state, i.updated_at);
        }
        for (const r of await get<Release>(`/repos/${repo}/releases?per_page=5`)) {
          if (!r.published_at) continue;
          await save(repo, "release", String(r.id), r.name || r.tag_name, r.html_url, r.author?.login ?? null, null, r.published_at);
        }
        const runs = await request<{ workflow_runs?: Run[] }>(`/repos/${repo}/actions/runs?status=failure&per_page=5`, { headers });
        for (const run of runs.data?.workflow_runs ?? []) {
          await save(
            repo,
            "workflow_failure",
            String(run.id),
            `${run.name ?? "CI"} en échec${run.head_branch ? ` (${run.head_branch})` : ""}`,
            run.html_url,
            null,
            run.conclusion ?? "failure",
            run.created_at,
          );
        }
      }
      await ctx.client.query(`DELETE FROM github_activity WHERE connector_id = $1 AND occurred_at < $2`, [ctx.connectorId, since]);
      return { counts: { created } };
    },
  };
}

export const github = githubConnector();
