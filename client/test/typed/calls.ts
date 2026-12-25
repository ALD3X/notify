// Ce que TypeScript accepte et refuse une fois les messages connus. tsc échoue si une ligne
// marquée @ts-expect-error est acceptée, ou si une autre est refusée.
import { notify, notifyMany, type NotifyInput } from '../../notify.ts';

const user = { userId: 'u1', email: 'lea@exemple.fr' as string | undefined };
const key = { idempotencyKey: 'order1:shipped' };
const data = { numero: 1, prénom: 'Léa' };

export const accepted: NotifyInput[] = [
  { ...user, ...key, event: 'order.shipped', data },
  { ...user, ...key, event: 'order.shipped', data: { ...data, inutile: new Date() } },
  { ...user, ...key, event: 'order.shipped', data: { numero: 1, prénom: null }, ttl: 60, sendAt: new Date() },
  { userId: 'u1', ...key, event: 'cart.reminder', data: { articles: 3 } },
  { ...user, ...key, event: 'welcome' },
  { ...user, ...key, event: 'welcome', from: 'support@exemple.fr' },
  { ...user, ...key, event: 'welcome', attachments: [{ filename: 'a.pdf', content: Buffer.from('x') }] },
];
export const many = () => notifyMany({ ...key, event: 'welcome', recipients: [{ userId: 'u1' }] });

export function refused() {
  // @ts-expect-error : événement inconnu
  notifyMany({ ...key, event: 'welcom', recipients: [{ userId: 'u1' }] });
  // @ts-expect-error : événement inconnu, ici une faute de frappe
  notify({ ...user, ...key, event: 'order.shiped', data });
  // @ts-expect-error : variable oubliée
  notify({ ...user, ...key, event: 'order.shipped', data: { numero: 1 } });
  // @ts-expect-error : aucune donnée
  notify({ ...user, ...key, event: 'order.shipped' });
  // @ts-expect-error : une variable qui peut manquer
  notify({ ...user, ...key, event: 'order.shipped', data: { ...data, prénom: undefined } });
  // @ts-expect-error : un objet s'afficherait « [object Object] »
  notify({ ...user, ...key, event: 'order.shipped', data: { ...data, prénom: { nom: 'Léa' } } });
  // @ts-expect-error : ce message part aussi par email, l'adresse est oubliée
  notify({ userId: 'u1', ...key, event: 'order.shipped', data });
}
