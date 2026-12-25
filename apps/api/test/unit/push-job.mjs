import { Logger } from '@nestjs/common';
import { PushProcessor } from '../../dist/push.processor.js';

Logger.overrideLogger(false);

export const devices = (...ids) => ids.map((id) => ({ id, isFid: true }));
export const fail = (code) => ({ success: false, error: { code: `messaging/${code}`, message: 'détail' } });

/** answer(id) décide de la réponse de Firebase pour chaque appareil. */
export function setup({ phones, attempt = 1, data = {}, answer = () => ({ success: true }) }) {
  const marks = [];
  const batches = [];
  const removed = [];
  const job = {
    data: { id: 'n1', ...data },
    attemptsMade: attempt - 1,
    opts: { attempts: 10 },
    updateData: async (next) => (job.data = next),
  };
  const service = {
    loadPending: async () => ({ id: 'n1', app_id: 'boutique', user_id: 'u1', title: 't', body: 'b' }),
    devicesOf: async () => phones,
    removeDevices: async (_app, ids) => removed.push(...ids),
    mark: async (...args) => marks.push(args),
  };
  const fcm = {
    messaging: async () => ({
      sendEach: async (messages) => {
        batches.push(messages.map((m) => m.fid ?? m.token));
        return { responses: messages.map((m) => answer(m.fid ?? m.token)) };
      },
    }),
  };
  const alerts = [];
  const found = async (problem) => alerts.push(problem);
  const run = () => new PushProcessor(service, service, service, fcm, { found }).process(job);
  return { job, marks, batches, removed, alerts, run };
}
