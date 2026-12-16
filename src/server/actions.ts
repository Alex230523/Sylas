import "server-only";
import { z } from "zod";
import { getAction, type ActionName, type ActionOf } from "@/actions/registry";
import { runAction } from "@/actions/run";
import { assertSameOrigin, readJson, readUpload, requestMeta, type Upload } from "./http";
import { getKeyring, getPool } from "./runtime";
import { requireMemberApi, requireOwnerApi } from "./session";

type Result<N extends ActionName> = Promise<Awaited<ReturnType<ActionOf<N>["run"]>>>;

/**
 * Même origine, puis session d'Alex — récente si l'action le demande
 * (zone protégée). Fait AVANT de lire le corps : une demande sans session ne
 * fait rien lire au serveur.
 */
async function ownerGate(request: Request, name: ActionName): Promise<void> {
  assertSameOrigin(request);
  await requireOwnerApi(request, { recentAuth: getAction(name).recentAuth === true });
}

function run<N extends ActionName>(request: Request, name: N, input: unknown): Result<N> {
  return runAction(getPool(), { kind: "owner" }, name, input, requestMeta(request), { keyring: getKeyring });
}

/**
 * La porte d'une route d'Alex vers la couche d'actions (lot 15) : même
 * origine, session, corps JSON borné, puis l'action. La route garde ce qui
 * est à elle — l'adresse, le code de réponse — et ne touche plus aux tables.
 *
 *   const task = await ownerAction(request, "tasks.update", (body) => ({ id, patch: body }));
 *
 * `maxBytes` borne le corps (64 Kio par défaut).
 */
export async function ownerAction<N extends ActionName>(
  request: Request,
  name: N,
  input: (body: unknown) => unknown = (body) => body,
  options: { maxBytes?: number } = {},
): Result<N> {
  await ownerGate(request, name);
  const body = await readJson(request, z.unknown(), options.maxBytes);
  return run(request, name, input(body));
}

/**
 * La même porte pour un envoi de fichier (formulaire ou fichier brut), borné
 * à `maxBytes` pendant la lecture.
 */
export async function ownerUploadAction<N extends ActionName>(
  request: Request,
  name: N,
  maxBytes: number,
  input: (upload: Upload) => unknown,
): Result<N> {
  await ownerGate(request, name);
  return run(request, name, input(await readUpload(request, maxBytes)));
}

/**
 * La porte d'une route d'un espace partagé (lot 16) : même origine, session
 * d'un proche dont l'espace de l'action est ouvert, corps JSON borné, puis
 * l'action — qui relit les espaces du proche avant de décider.
 */
export async function memberAction<N extends ActionName>(
  request: Request,
  name: N,
  input: (body: unknown) => unknown = (body) => body,
  options: { maxBytes?: number } = {},
): Result<N> {
  assertSameOrigin(request);
  const space = getAction(name).space;
  if (!space) throw new Error(`${name} n'appartient à aucun espace partagé`);
  const session = await requireMemberApi(request, space.id, space.level);
  const body = await readJson(request, z.unknown(), options.maxBytes);
  return runAction(getPool(), { kind: "member", userId: session.userId, spaces: [] }, name, input(body), requestMeta(request));
}
