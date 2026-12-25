import assert from 'node:assert/strict';
import { eventually } from './calls.mjs';
import { admin } from './people.mjs';
import { db } from './state.mjs';

export const openAlerts = async (call = admin) => (await call('GET', '/alerts')).body.rows;
export const clearAlerts = () => db.query('DELETE FROM alerts');
export const removeRules = async () => {
  for (const { id } of (await admin('GET', '/alerting')).body.rules) {
    assert.equal((await admin('DELETE', `/alerting/rules/${id}`)).status, 204);
  }
};

export const problems = async () =>
  (await openAlerts()).map(({ app, key, level }) => [app, key, level]);
/** Attend cette alerte : elle s'enregistre juste après la réponse à l'app, pas avant. */
export const raised = (key) =>
  eventually(async () => (await openAlerts()).find((alert) => alert.key === key), `l'alerte ${key}`);
