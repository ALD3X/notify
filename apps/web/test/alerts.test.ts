import { expect, test } from 'vitest';
import { delay, describeRule, gapIn } from '@/lib/alert-rules';
import { nextStep } from '@/lib/alert-steps';
import { endOf } from '@/lib/alerts';
import type { Alert, Alerting, AlertRule } from '@/lib/types';

const rule = (more: Partial<AlertRule> = {}): AlertRule => ({
  id: 'x',
  name: 'Règle',
  active: true,
  level: 'error',
  everywhere: true,
  service: false,
  apps: [],
  afterMinutes: 0,
  repeatMinutes: null,
  roles: [],
  users: [],
  byEmail: false,
  byPush: false,
  channels: [],
  ...more,
});
const roles = [{ id: 'r1', name: 'Support' }];
const channels = [{ id: 'c1', name: 'Astreinte' }];

test('une règle se lit comme une phrase', () => {
  const simple = rule({ roles: ['r1'], users: ['lea@exemple.fr'], byEmail: true, byPush: true });
  expect(describeRule(simple, roles, channels)).toEqual({
    scope: 'Toutes les apps et le service',
    who: 'Support et lea@exemple.fr, par email et push',
    when: 'Tout de suite',
  });
  const precise = rule({
    everywhere: false,
    apps: ['agenda', 'boutique'],
    service: true,
    channels: ['c1'],
    afterMinutes: 15,
    repeatMinutes: 60,
  });
  expect(describeRule(precise, roles, channels)).toEqual({
    scope: 'agenda, boutique et le service',
    who: 'Astreinte',
    when: 'Après 15 minutes sans prise en charge, puis toutes les heures',
  });
  // Une règle inachevée dit ce qui lui manque.
  expect(describeRule(rule({ everywhere: false }), roles, channels)).toMatchObject({
    scope: 'Aucune app',
    who: 'Personne',
  });
  expect(delay(240)).toBe('4 heures');
});

test("signale les réglages qui laisseraient une panne sans témoin", () => {
  const alerting = (rules: AlertRule[], senderEmail = 'a@b.fr'): Alerting => ({
    rules,
    channels: [],
    settings: { senderName: '', senderEmail, dashboardUrl: '' },
    dryRun: false,
  });
  const byEmail = rule({ roles: ['r1'], byEmail: true });
  const byChannel = rule({ channels: ['c1'] });
  expect(gapIn(alerting([rule({ active: false })]))).toMatch(/Aucune règle n'est active/);
  expect(gapIn(alerting([byEmail], ''))).toMatch(/expéditeur/);
  expect(gapIn(alerting([byEmail]))).toMatch(/Si SendGrid tombe/);
  expect(gapIn(alerting([byEmail, byChannel]))).toBeNull();
  expect(gapIn(alerting([byChannel], ''))).toBeNull();
});

test('dit comment une alerte a fini', () => {
  const alert = (more: Partial<Alert>) =>
    ({ resolvedBy: null, reported: false, forgotten: false, ...more }) as Alert;
  expect(endOf(alert({ resolvedBy: 'lea@exemple.fr' }))).toBe('Résolue par lea@exemple.fr');
  expect(endOf(alert({}))).toBe('Réglée');
  expect(endOf(alert({ reported: true }))).toBe("Réglée par l'app");
  expect(endOf(alert({ reported: true, forgotten: true }))).toBe('Fermée faute de nouvelles');
});

test('une alerte du service mène là où la comprendre ou la corriger', () => {
  const step = (key: string, more: Partial<Alert> = {}) =>
    nextStep({ app: 'boutique', key, reported: false, canChange: true, ...more } as Alert);
  expect(step('failures:email')?.href).toBe('/apps/boutique/log?period=today&state=failed');
  expect(step('unknown-event')?.href).toBe('/apps/boutique/new-message');
  expect(step('unknown-event', { canChange: false })).toBeNull();
  expect(step('silence')?.href).toBe('/apps/boutique/settings');
  expect(step('mailbox')?.href).toBe('/apps/boutique/log?period=today&state=queued');
  expect(step('refused:sender')?.href).toBe('/apps/boutique/settings#microsoft');
  // Seul un administrateur ouvre la page de Microsoft 365.
  const key = { app: null, key: 'microsoft-key', reported: false, canChange: true } as Alert;
  expect([nextStep(key, true)?.href, nextStep(key)]).toEqual(['/admin/microsoft', null]);
  const sso = { ...key, key: 'sso-key' };
  expect([nextStep(sso, true)?.href, nextStep(sso)]).toEqual(['/admin/sso', null]);
  // Le service lui-même n'a pas de page, et une app nomme ses alertes comme elle veut.
  expect(step('redis', { app: null })).toBeNull();
  expect(step('limit', { reported: true })).toBeNull();
});
