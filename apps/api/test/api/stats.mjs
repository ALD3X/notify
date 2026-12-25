import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, db } from '../service.mjs';

test('les KPI correspondent à la base', async () => {
  const { body: all } = await admin('GET', '/stats?period=7');
  const { body: one } = await admin('GET', '/stats?period=7&app=app1');
  assert.ok(all.apps.length > 1);
  assert.deepEqual(one.apps.map((a) => a.id), ['app1']);
  assert.equal(all.apps.find((a) => a.id === 'app2').firebaseProject, 'app2-nouveau');

  for (const [stats, app] of [[all, null], [one, 'app1']]) {
    // Recalcul sans passer par le code du service.
    const { rows } = await db.query(
      `SELECT app_id, user_id, channel, status, attempts, delivered_at, rejected_at,
         extract(epoch FROM sent_at - created_at)::float8 AS delay
       FROM notifications
       WHERE ($1::text IS NULL OR app_id = $1) AND created_at >= $2 AND created_at < $3`,
      [app, stats.period.from, stats.period.to],
    );
    const count = (test) => rows.filter(test).length;
    const { totals } = stats;
    assert.equal(totals.email, count((r) => r.status === 'sent' && r.channel === 'email'));
    assert.equal(totals.push, count((r) => r.status === 'sent' && r.channel === 'push'));
    assert.equal(totals.failed, count((r) => r.status === 'failed'));
    assert.equal(totals.skipped, count((r) => r.status === 'skipped'));
    assert.equal(totals.retried, count((r) => r.status === 'sent' && r.attempts > 1));
    assert.equal(totals.delivered, count((r) => r.delivered_at && !r.rejected_at));
    assert.equal(totals.rejected, count((r) => r.rejected_at));
    const sent = rows.filter((r) => r.status === 'sent');
    assert.equal(totals.users, new Set(sent.map((r) => `${r.app_id} ${r.user_id}`)).size);
    const delays = sent.map((r) => r.delay).sort((a, b) => a - b);
    const middle = (delays.length - 1) / 2;
    const median = (delays[Math.floor(middle)] + delays[Math.ceil(middle)]) / 2;
    assert.ok(Math.abs(totals.median - median) < 1e-6);
    assert.equal(stats.delays.reduce((a, b) => a + b), sent.length);
    assert.ok(totals.retried > 0 && totals.failed > 0 && totals.skipped > 0);

    // Le graphique, les événements et les causes racontent la même chose que les totaux.
    const total = (list, key) => list.reduce((sum, item) => sum + item[key], 0);
    const points = stats.apps.flatMap((a) => a.series);
    assert.equal(total(points, 'email'), totals.email);
    assert.equal(total(points, 'push'), totals.push);
    assert.equal(total(points, 'failed'), totals.failed);
    assert.equal(total(stats.events, 'sent'), sent.length);
    assert.equal(total(stats.hours, 'count'), sent.length);
    const causes = Object.groupBy(stats.causes, (c) => c.kind);
    assert.equal(total(causes.failed, 'count'), totals.failed);
    assert.equal(total(causes.rejected, 'count'), totals.rejected);
    assert.equal(stats.queue.waiting, count((r) => r.status === 'queued'));
  }
});
