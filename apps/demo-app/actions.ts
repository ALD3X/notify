import {
  type AlertInput,
  getPreferences,
  raiseAlert,
  registerDevice,
  resolveAlert,
  unregisterDevice,
  webPushConfig,
} from '../../client/notify.ts';
import { type Call, call, type Form, state, userId } from './calls.ts';
import { orders } from './orders.ts';

const trouble: AlertInput = {
  level: 'critical',
  key: 'paiement',
  title: 'Les paiements échouent',
  detail: 'La banque ne répond plus.',
};

/** Un élément par bouton de la page. */
export const actions: Record<string, (form: Form) => Call> = {
  ...orders,
  login: () => ({
    code: `registerDevice('${userId}', ${JSON.stringify(state.phone)})`,
    run: () => registerDevice(userId, state.phone),
  }),
  logout: () => ({
    code: `unregisterDevice(${JSON.stringify(state.phone)})`,
    run: () => unregisterDevice(state.phone),
  }),
  preferences: () => ({
    code: `getPreferences('${userId}')`,
    run: async () => {
      const { url } = await getPreferences(userId);
      return url ?? "Le service n'a pas d'adresse publique : définissez PUBLIC_URL.";
    },
  }),
  /** Ce qu'il faut au navigateur pour s'inscrire chez Firebase. */
  config: () => ({ code: 'webPushConfig()', run: webPushConfig }),
  /** Le navigateur a reçu son identifiant de Firebase : il remplace le faux téléphone. */
  browser: ({ fid }) => {
    if (!fid) throw new Error("Firebase n'a pas donné d'identifiant à ce navigateur.");
    const previous = state.phone;
    state.phone = { fid };
    return {
      code: `registerDevice('${userId}', ${JSON.stringify(state.phone)})`,
      run: async () => {
        if (previous.fid !== fid) await unregisterDevice(previous);
        await registerDevice(userId, state.phone);
      },
    };
  },
  trouble: () => ({
    code: `raiseAlert(${JSON.stringify(trouble, null, 2)})`,
    run: () => raiseAlert(trouble),
  }),
  fixed: () => ({
    code: `resolveAlert('${trouble.key}')`,
    run: () => resolveAlert(trouble.key!),
  }),
  unknown: ({ email }) =>
    call({ userId, email, event: 'inconnu', idempotencyKey: `order${state.order}:inconnu` }),
  badKey: () => ({
    code: "fetch(`${NOTIFY_URL}/notify`, { headers: { 'X-Api-Key': 'mauvaise-cle' }, … })",
    run: async () => {
      const res = await fetch(`${process.env.NOTIFY_URL}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': 'mauvaise-cle' },
        body: '{}',
      });
      throw new Error(`notify ${res.status} : ${await res.text()}`);
    },
  }),
};
