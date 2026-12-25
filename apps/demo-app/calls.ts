import { type NotifyInput, notify } from '../../client/notify.ts';

export const userId = 'client-demo';

/** Ce que la boutique retient d'un clic à l'autre. */
export const state: {
  /** Un faux téléphone, ou le navigateur s'il s'inscrit. */
  phone: { fid: string };
  /** Un numéro neuf à chaque lancement. */
  order: number;
  last?: NotifyInput;
  /** L'idempotencyKey du dernier rappel programmé. */
  reminder?: string;
} = { phone: { fid: 'telephone-demo' }, order: Date.now() % 1_000_000 };

export interface Form {
  email?: string;
  /** La personne de l'équipe qui écrit au client. */
  from?: string;
  fid?: string;
}

/** Le code qu'une vraie app écrirait, et l'appel qu'il déclenche. */
export interface Call {
  code: string;
  run: () => Promise<unknown>;
}

export const call = (input: NotifyInput): Call => ({
  code: `notify(${JSON.stringify(input, null, 2)})`,
  run: () => notify(input),
});

export function send(input: NotifyInput): Call {
  state.last = input;
  return call(input);
}
