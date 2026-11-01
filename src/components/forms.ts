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
 */
export function submitHandler(handler: (data: FormData, form: HTMLFormElement) => unknown) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void handler(new FormData(form), form);
  };
}
