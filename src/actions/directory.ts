import { z } from "zod";
import {
  changeListMembers,
  createContactList,
  createListInput,
  deleteContactList,
  directorySettingsInput,
  favoriteInput,
  favoritesInput,
  listMembersInput,
  setFavorite,
  setFavorites,
  updateContactList,
  updateDirectorySettings,
  updateListInput,
} from "../domains/crm/directory";
import { defineAction } from "./action";

/**
 * Communication V7, étape 04 : l'annuaire des contacts. Favoris, réglages d'affichage et listes ne touchent
 * jamais une fiche ni le carnet Apple ; supprimer une liste ne supprime aucun contact.
 */
export const setFavoriteAction = defineAction({
  name: "crm.favorite.set",
  module: "crm",
  summary: "Ajouter une personne aux favoris de l'annuaire, ou l'en retirer",
  effect: "update",
  agents: "forbidden",
  input: favoriteInput,
  run: ({ db, actor }, input) => setFavorite(db, input, actor),
});

export const setFavoritesAction = defineAction({
  name: "crm.favorite.set_many",
  module: "crm",
  summary: "Mettre ou retirer l'étoile de plusieurs personnes à la fois",
  effect: "update",
  agents: "forbidden",
  input: favoritesInput,
  run: ({ db, actor }, input) => setFavorites(db, input, actor),
});

export const updateDirectorySettingsAction = defineAction({
  name: "crm.directory.settings",
  module: "crm",
  summary: "Choisir grille ou liste, le tri, les colonnes et les champs des cartes de l'annuaire",
  effect: "update",
  agents: "forbidden",
  input: directorySettingsInput,
  run: ({ db, actor }, input) => updateDirectorySettings(db, input, actor),
});

export const createContactListAction = defineAction({
  name: "crm.list.create",
  module: "crm",
  summary: "Créer une liste de contacts, manuelle ou dynamique (par une règle)",
  effect: "create",
  agents: "validation",
  input: createListInput,
  run: ({ db, actor }, input) => createContactList(db, input, actor),
});

export const updateContactListAction = defineAction({
  name: "crm.list.update",
  module: "crm",
  summary: "Renommer une liste de contacts, ou changer la règle d'une liste dynamique",
  effect: "update",
  agents: "validation",
  input: updateListInput,
  run: ({ db, actor }, input) => updateContactList(db, input, actor),
});

export const changeListMembersAction = defineAction({
  name: "crm.list.members",
  module: "crm",
  summary: "Ajouter des personnes à une liste manuelle, ou les en retirer",
  effect: "update",
  agents: "validation",
  input: listMembersInput,
  run: ({ db, actor }, input) => changeListMembers(db, input, actor),
});

export const deleteContactListAction = defineAction({
  name: "crm.list.delete",
  module: "crm",
  summary: "Supprimer une liste (aucun contact n'est supprimé)",
  effect: "delete",
  agents: "forbidden",
  input: z.strictObject({ id: z.uuid() }),
  run: ({ db, actor }, input) => deleteContactList(db, input.id, actor),
});
