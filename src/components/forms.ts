import type { FormEvent } from "react";

/**
 * Gestionnaire d'envoi de formulaire qui NE VIDE PAS les champs.
 *
 * Avec `<form action={fn}>`, React 19 réinitialise le formulaire dès que
 * l'action se termine, même quand elle vient d'afficher une erreur : après un
 * mauvais code ou un mauvais jeton, il faudrait tout retaper. Les formulaires
 * de SYLAS passent donc par `onSubmit={submitHandler(fn)}` : les champs
 * restent remplis, et `fn` reçoit le formulaire pour le vider lui-même en cas
 * de succès (`form.reset()`).
 *
 * Le bouton cliqué fait partie des données (`name="intent" value="…"`) : un
 * même formulaire peut ainsi « Enregistrer » ou « Envoyer ».
 *
 * Un formulaire n'est envoyé qu'une fois à la fois (plan unique 09) : un double
 * clic, ou Entrée puis clic avant que le bouton se grise, ne crée pas deux
 * tâches ni deux rendez-vous. Le suivant passe dès que le premier a répondu.
 */
const sending = new WeakSet<HTMLFormElement>();

export function submitHandler(handler: (data: FormData, form: HTMLFormElement) => unknown) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (sending.has(form)) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter ?? null;
    const result = handler(new FormData(form, submitter), form);
    if (result instanceof Promise) {
      sending.add(form);
      void result.finally(() => sending.delete(form)).catch(() => undefined);
    }
  };
}
