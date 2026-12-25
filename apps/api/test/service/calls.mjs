import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { base, db } from './state.mjs';

/** Attend qu'une condition soit vraie : les alertes partent un instant après leur cause. */
export async function eventually(check, what = 'la condition attendue') {
  for (let i = 0; i < 80; i++) {
    const result = await check();
    if (result) return result;
    await sleep(100);
  }
  throw new Error(`Toujours pas : ${what}`);
}

/** Lance une commande de la CLI et renvoie la dernière ligne affichée. */
export const cli = (...args) =>
  execFileSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .at(-1);

export async function request(method, path, { key, session, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(key && { 'X-Api-Key': key }),
      ...(session && { Authorization: `Bearer ${session}` }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text && JSON.parse(text) };
}

/** Attend que toutes les notifications d'un utilisateur soient traitées. */
export async function settled(userId) {
  for (let i = 0; i < 150; i++) {
    const { rows } = await db.query(
      'SELECT channel, status, error FROM notifications WHERE user_id = $1',
      [userId],
    );
    if (rows.length && rows.every((r) => r.status !== 'queued')) {
      return Object.fromEntries(rows.map((r) => [r.channel, r]));
    }
    await sleep(100);
  }
  throw new Error(`Notifications de ${userId} toujours en attente`);
}

export const keys = {};
export const send = (appId, body) =>
  request('POST', '/notify', {
    key: keys[appId],
    body: {
      event: 'order.shipped',
      idempotencyKey: randomUUID(),
      data: { num: 42, prénom: 'Léa' },
      ...body,
    },
  });
export const addDevice = (appId, userId, fid) =>
  request('POST', '/devices', { key: keys[appId], body: { userId, fid } });

export const emailOf = async (userId) =>
  (await db.query("SELECT * FROM notifications WHERE user_id = $1 AND channel = 'email'", [userId]))
    .rows[0];

/** Des envois passés, écrits directement en base. */
export const past = (appId, status, count, { channel = 'email', minutes = 1, ...more } = {}) =>
  db.query(
    `INSERT INTO notifications (app_id, user_id, event, channel, idempotency_key, title, body, status,
       error, created_at, sent_at, delivered_at, rejected_at, complained_at)
     SELECT $1, 'u' || n, 'e', $2, gen_random_uuid(), '', '', $3, $4, at,
       CASE WHEN $3 = 'sent' THEN at END, CASE WHEN $6 = 'delivered' THEN at END,
       CASE WHEN $6 = 'rejected' THEN at END, CASE WHEN $7 THEN at END
     FROM (SELECT n, now() - make_interval(secs => $5 * 60 + n) AS at FROM generate_series(1, $8) n) t`,
    [appId, channel, status, more.error ?? null, minutes, more.fate ?? null, more.complained ?? false, count],
  );
