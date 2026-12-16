import { z } from "zod";
import { categoryCreateSchema, categoryUpdateSchema, createCategory, updateCategory } from "../domains/tasks/categories";
import { archiveProject, createProject, projectInputSchema, projectPatchSchema, updateProject } from "../domains/tasks/projects";
import { deleteTemplate, saveTemplate, setTemplateEnabled, templateInputSchema } from "../domains/tasks/templates";
import { audit } from "../lib/audit/audit";
import { contextCreateSchema, contextUpdateSchema, createContext, updateContext } from "../lib/contexts/contexts";
import { linkInputSchema, linkItems, unlinkItems } from "../lib/items/links";
import { setModuleEnabled } from "../lib/modules/settings";
import { defineAction } from "./action";

/**
 * Actions d'organisation (lot 15) : projets, catégories et modèles de
 * tâches, contextes, liens entre éléments, modules. ADR 0050 : une IA crée
 * et relie seule (projets, liens) ; ce qui règle SYLAS — catégories,
 * contextes, modules — ou automatise — un modèle de tâches se déclenche seul
 * — demande la validation d'Alex, comme tout retrait.
 */

const slug = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const id = z.uuid();

export const createProjectAction = defineAction({
  name: "tasks.project.create",
  module: "taches",
  summary: "Créer un projet (un ensemble de tâches)",
  effect: "create",
  agents: "autonomous",
  // Un projet créé dans SYLAS a la source « sylas » : l'import passe par son propre script.
  input: projectInputSchema.omit({ source: true, externalId: true }),
  run: ({ db, actor }, input) => createProject(db, input, actor),
});

export const updateProjectAction = defineAction({
  name: "tasks.project.update",
  module: "taches",
  summary: "Modifier un projet",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: projectPatchSchema }),
  run: ({ db, actor }, input) => updateProject(db, input.id, input.patch, actor),
});

export const archiveProjectAction = defineAction({
  name: "tasks.project.archive",
  module: "taches",
  summary: "Archiver un projet",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archiveProject(db, input.id, actor),
});

export const createTaskCategoryAction = defineAction({
  name: "tasks.category.create",
  module: "taches",
  summary: "Ajouter une catégorie de tâches",
  effect: "create",
  agents: "validation",
  input: categoryCreateSchema,
  run: ({ db, actor }, input) => createCategory(db, input, actor),
});

export const updateTaskCategoryAction = defineAction({
  name: "tasks.category.update",
  module: "taches",
  summary: "Renommer, ranger ou archiver une catégorie de tâches",
  effect: "update",
  agents: "validation",
  input: z.object({ id: slug, patch: categoryUpdateSchema }),
  run: ({ db, actor }, input) => updateCategory(db, input.id, input.patch, actor),
});

export const createTemplateAction = defineAction({
  name: "tasks.template.create",
  module: "taches",
  summary: "Ajouter un modèle de tâches (il se déclenche seul sur un événement de l'agenda)",
  effect: "create",
  agents: "validation",
  input: templateInputSchema,
  run: ({ db, actor }, input) => saveTemplate(db, null, input, actor),
});

export const updateTemplateAction = defineAction({
  name: "tasks.template.update",
  module: "taches",
  summary: "Modifier un modèle de tâches",
  effect: "update",
  agents: "validation",
  input: z.object({ id, template: templateInputSchema }),
  run: ({ db, actor }, input) => saveTemplate(db, input.id, input.template, actor),
});

export const enableTemplateAction = defineAction({
  name: "tasks.template.enable",
  module: "taches",
  summary: "Activer ou couper un modèle de tâches",
  effect: "update",
  agents: "validation",
  input: z.object({ id, enabled: z.boolean() }),
  run: ({ db, actor }, input) => setTemplateEnabled(db, input.id, input.enabled, actor),
});

export const deleteTemplateAction = defineAction({
  name: "tasks.template.delete",
  module: "taches",
  summary: "Retirer un modèle de tâches",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => deleteTemplate(db, input.id, actor),
});

export const createContextAction = defineAction({
  name: "contexts.create",
  module: "socle",
  summary: "Ajouter un contexte (une casquette : club, projet, perso…)",
  effect: "create",
  agents: "validation",
  input: contextCreateSchema,
  run: ({ db, actor }, input) => createContext(db, input, actor),
});

export const updateContextAction = defineAction({
  name: "contexts.update",
  module: "socle",
  summary: "Modifier un contexte (nom, couleur, archivé)",
  effect: "update",
  agents: "validation",
  input: z.object({ id: slug, patch: contextUpdateSchema }),
  run: ({ db, actor }, input) => updateContext(db, input.id, input.patch, actor),
});

export const linkItemsAction = defineAction({
  name: "items.link",
  module: "socle",
  summary: "Relier deux éléments (une tâche à un événement, un mail à une personne…)",
  effect: "create",
  agents: "autonomous",
  input: linkInputSchema,
  run: async ({ db, actor, meta }, input) => {
    const outcome = await linkItems(db, input, actor);
    if (outcome.created) {
      await audit(db, {
        actor,
        action: "items.link_created",
        target: outcome.link.id,
        details: { relation: outcome.link.relation },
        ...meta,
      });
    }
    return outcome;
  },
});

export const unlinkItemsAction = defineAction({
  name: "items.unlink",
  module: "socle",
  summary: "Défaire un lien entre deux éléments",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: async ({ db, actor, meta }, input) => {
    const link = await unlinkItems(db, input.id, actor);
    await audit(db, { actor, action: "items.link_deleted", target: input.id, details: { relation: link.relation }, ...meta });
    return { link };
  },
});

export const setModuleEnabledAction = defineAction({
  name: "modules.enable",
  module: "socle",
  summary: "Activer ou couper un module de SYLAS",
  effect: "update",
  agents: "validation",
  input: z.object({ id: z.string().max(60), enabled: z.boolean() }),
  run: ({ db, actor }, input) => setModuleEnabled(db, input.id, input.enabled, actor),
});
