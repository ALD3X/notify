import { app, db, send, start } from '../service.mjs';

start(10);

/** Envoie un email seul, sans push. */
export const sendMail = (appId, userId, more = {}) =>
  send(appId, { userId, email: `${userId}@exemple.fr`, event: 'mail', ...more });
/** Met les files en pause le temps de préparer un test, puis les relance. */
export async function whileStopped(work) {
  const { getQueueToken } = await import('@nestjs/bullmq');
  const queues = ['email', 'push'].map((name) => app.get(getQueueToken(name)));
  await Promise.all(queues.map((q) => q.pause()));
  try {
    return await work(...queues);
  } finally {
    await Promise.all(queues.map((q) => q.resume()));
  }
}
export const stateOf = async (userId) =>
  (await db.query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY channel', [userId])).rows;
