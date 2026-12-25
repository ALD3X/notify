import { useActionState } from 'react';

/**
 * Un formulaire dont l'action a besoin d'autre chose que ses champs, comme l'app concernée.
 * Jamais avec action.bind(...) : si le formulaire part avant la fin du chargement, Next 16.5.3
 * recommence sans fin à dessiner la page, et occupe un processeur. Ici, React le garde et
 * l'envoie une fois la page prête.
 */
export const useFormAction = <State>(
  action: (form: FormData) => Promise<State>,
  initial: Awaited<State>,
) => useActionState((_: Awaited<State>, form: FormData) => action(form), initial);
