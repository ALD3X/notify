import { expect, test } from 'vitest';
import { comparedTo, readPeriod, refreshDelay, withQuery } from '@/lib/period';

test("lit la période dans l'adresse, 30 jours sinon", () => {
  expect(readPeriod({ period: 'live' })).toEqual({ period: 'live' });
  expect(readPeriod({ from: '2026-12-01', to: '2026-12-23' })).toEqual({
    from: '2026-12-01',
    to: '2026-12-23',
  });
  for (const params of [
    {},
    { period: '12' },
    { period: ['7', '90'] }, // ?period=7&period=90
    { from: '2026-12-01' },
    { from: '01/12/2026', to: '23/12/2026' },
  ]) {
    expect(readPeriod(params)).toEqual({ period: '30' });
  }
});

test('met à jour souvent le temps réel, jamais une période terminée', () => {
  const [past, future] = [-1, 1].map((days) =>
    new Date(Date.now() + days * 86_400_000).toISOString(),
  );
  expect(refreshDelay({ period: 'live' }, future)).toBe(3);
  expect(refreshDelay({ period: 'today' }, future)).toBe(10);
  expect(refreshDelay({ period: '7' }, future)).toBe(60);
  expect(refreshDelay({ from: '2026-01-01', to: '2026-01-31' }, past)).toBeNull();
});

test('dit à quoi se compare la période', () => {
  expect(comparedTo({ period: 'today' })).toBe('à hier à la même heure');
  expect(comparedTo({ period: '90' })).toBe('aux 90 jours précédents');
  expect(comparedTo({ from: '2026-12-01', to: '2026-12-23' })).toBe('à la même durée juste avant');
});

test("garde dans l'adresse les seuls filtres remplis", () => {
  const filters = { period: '7', app: undefined, event: '', search: 'léa & co' };
  expect(withQuery('/log', filters)).toBe('/log?period=7&search=l%C3%A9a+%26+co');
  expect(withQuery('/log', { app: '' })).toBe('/log');
});
