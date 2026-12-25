// Sans notify-events.d.ts, rien ne change pour les apps qui utilisent déjà ce client.
import { notify, type NotifyInput } from '../notify.ts';

const input: NotifyInput = { userId: 'u1', event: 'n’importe', idempotencyKey: 'x' };
export const calls = () => [
  notify(input),
  notify({ ...input, email: 'lea@exemple.fr', data: { numero: 1, quand: new Date() } }),
  // @ts-expect-error : idempotencyKey reste obligatoire
  notify({ userId: 'u1', event: 'x' }),
];
