import { cancelNotification, notify } from '../../client/notify.ts';
import { type Call, call, type Form, send, state, userId } from './calls.ts';

/** Beaucoup de commandes au même instant, comme pendant une vente privée. */
const RUSH = 200;
async function rush(email?: string) {
  const buy = () =>
    notify({
      userId,
      email,
      event: 'order.paid',
      idempotencyKey: `order${++state.order}:paid`,
      data: { numero: state.order, prenom: 'Camille', montant: '49,90 €' },
    });
  for (let sent = 0; sent < RUSH; sent += 20) await Promise.all(Array.from({ length: 20 }, buy));
  return `${RUSH} emails acceptés`;
}

/** Les boutons qui envoient des messages. Chaque envoi concerne une nouvelle commande. */
export const orders: Record<string, (form: Form) => Call> = {
  paid: ({ email }) =>
    send({
      userId,
      email,
      event: 'order.paid',
      idempotencyKey: `order${++state.order}:paid`,
      data: { numero: state.order, prenom: 'Camille', montant: '49,90 €' },
    }),
  shipped: ({ email }) =>
    send({
      userId,
      email,
      event: 'order.shipped',
      idempotencyKey: `order${++state.order}:shipped`,
      data: { numero: state.order, prenom: 'Camille' },
    }),
  // La page donne l'adresse d'où écrire, pour en essayer plusieurs. Une vraie app la lit dans la
  // session de la personne connectée : sinon, chacun pourrait écrire au nom d'un autre.
  invoice: ({ email, from }) =>
    send({
      userId,
      email,
      from,
      event: 'invoice.sent',
      idempotencyKey: `order${++state.order}:invoice`,
      data: { numero: state.order, prenom: 'Camille' },
    }),
  cart: () =>
    send({
      userId,
      event: 'cart.reminder',
      idempotencyKey: `cart${++state.order}:reminder`,
      data: { articles: 3 },
    }),
  remind: () => {
    state.reminder = `cart${++state.order}:reminder`;
    return call({
      userId,
      event: 'cart.reminder',
      idempotencyKey: state.reminder,
      data: { articles: 3 },
      sendAt: new Date(Date.now() + 60_000),
    });
  },
  forget: () => {
    if (!state.reminder) throw new Error("Aucun rappel programmé pour l'instant.");
    const key = state.reminder;
    return {
      code: `cancelNotification('${key}')`,
      run: async () => ((await cancelNotification(key)) ? 'Rappel annulé' : 'Trop tard, il est parti'),
    };
  },
  rush: ({ email }) => ({
    code: 'for (const commande of commandes) {\n  notify({ event: \'order.paid\', … })\n}',
    run: () => rush(email),
  }),
  replay: () => {
    if (!state.last) throw new Error("Rien à rejouer pour l'instant : simulez d'abord un envoi.");
    return call(state.last);
  },
};
