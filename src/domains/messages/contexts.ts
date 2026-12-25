/**
 * Contextes des empreintes et du chiffrement des messages, partagés par la relève (`threads.ts`) et la réponse
 * (`compose.ts`) : une empreinte calculée d'un côté doit se retrouver de l'autre.
 */
export const ENTRY_CONTEXT = "message_entries/native";
export const THREAD_CONTEXT = "message_threads/native";
