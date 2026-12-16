import { z } from "zod";
import { retryMemo } from "../domains/notes/memo";
import { createQuote, quoteInputSchema, removeQuote } from "../domains/notes/quotes";
import { createNote, meetingNote, noteInputSchema, notePatchSchema, removeNote, updateNote } from "../domains/notes/notes";
import { defineAction } from "./action";

/**
 * Actions des notes (lot 15). Écrire ou compléter une note, une IA le fait
 * seule (ADR 0050 : « modifier les documents autorisés ») ; en retirer une
 * demande la validation d'Alex.
 */

const id = z.uuid();
// Une note peut porter un long texte : la porte lit jusqu'à 600 Kio.
export const NOTE_MAX_BYTES = 600 * 1024;

export const createNoteAction = defineAction({
  name: "notes.note.create",
  module: "notes",
  summary: "Écrire une note",
  effect: "create",
  agents: "autonomous",
  input: noteInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createNote(db, input, actor) }),
});

export const updateNoteAction = defineAction({
  name: "notes.note.update",
  module: "notes",
  summary: "Modifier une note",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: notePatchSchema }),
  run: ({ db, actor }, input) => updateNote(db, input.id, input.patch, actor),
});

export const removeNoteAction = defineAction({
  name: "notes.note.remove",
  module: "notes",
  summary: "Retirer une note",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeNote(db, input.id, actor),
});

export const meetingNoteAction = defineAction({
  name: "notes.meeting_note.open",
  module: "notes",
  summary: "Ouvrir la note de réunion d'un événement (créée depuis le modèle « Réunion » s'il le faut)",
  effect: "create",
  agents: "autonomous",
  input: z.object({ eventId: id }),
  run: ({ db, actor }, input) => meetingNote(db, input.eventId, actor),
});

export const retryMemoAction = defineAction({
  name: "notes.memo.retry",
  module: "notes",
  summary: "Refaire le compte rendu d'un mémo dont la lecture a échoué",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id }),
  run: ({ db, actor }, input) => retryMemo(db, input.id, actor),
});

export const createQuoteAction = defineAction({
  name: "notes.quote.create",
  module: "notes",
  summary: "Garder une citation",
  effect: "create",
  agents: "autonomous",
  input: quoteInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createQuote(db, input, actor) }),
});

export const removeQuoteAction = defineAction({
  name: "notes.quote.remove",
  module: "notes",
  summary: "Retirer une citation",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeQuote(db, input.id, actor),
});
