# `src/server` — la colle entre Next.js et le cœur

Le seul endroit où Next.js et le socle (`src/lib`) se rencontrent. Chaque fichier importe `server-only` : il ne peut jamais finir dans le code envoyé au navigateur.

| Fichier      | Rôle                                                                                                                                                                                                      |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runtime.ts` | Instances partagées du serveur web (pool PostgreSQL, Better Auth, trousseau, journal technique, expéditeur Web Push), créées à la première utilisation et rangées sur `globalThis` (rechargement à chaud) |
| `session.ts` | `requireOwnerPage()` (pages : redirige vers `/connexion` ou vers la sécurité si passkey/TOTP manquent) et `requireOwnerApi()` (routes : 401/403, option `recentAuth`)                                     |
| `http.ts`    | Outils des routes API : `assertSameOrigin` (CSRF), `readJson` (corps borné + Zod), `json`, `failure` (code stable, jamais de détail interne), `requestMeta` (adresse et navigateur pour l'audit)          |

## Squelette d'une route API

```ts
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request); // toute modification
    const session = await requireOwnerApi(request); // { recentAuth: true } pour une zone sensible
    const input = await readJson(request, schemaZod);
    const result = await fonctionDuCoeur(getPool(), input, "owner");
    return json(result, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
```

Pas de logique métier ici ni dans `src/app` : elle va dans `src/lib` ou `src/domains`.
