import { expect, test } from 'vitest';
import { formatCount, formatDuration, formatShare, plural } from '@/lib/format';
import { formatPoint, formatRange, formatTick } from '@/lib/format-date';
import { rejectReason } from '@/lib/reasons';

/** Le français sépare les milliers et les unités par des espaces insécables. */
const plain = (text: string) => text.replace(/\s/g, ' ');

test('écrit les nombres à la française', () => {
  expect(plain(formatCount(1_234_567))).toBe('1 234 567');
  expect(plain(plural(0, 'échec', 'échecs'))).toBe('0 échec');
  expect(plain(plural(1, 'échec', 'échecs'))).toBe('1 échec');
  expect(plain(plural(2, 'échec', 'échecs'))).toBe('2 échecs');
});

test("une part sans total s'affiche en tiret, pas en NaN", () => {
  expect(plain(formatShare(973, 1_000))).toBe('97,3 %');
  expect(formatShare(0, 0)).toBe('–');
});

test("choisit l'unité de durée la plus lisible", () => {
  const cases: [number | null, string][] = [
    [null, '–'],
    [0.754, '750 ms'],
    [0.996, '1 s'], // et non « 1000 ms »
    [2.44, '2,4 s'],
    [180, '3 min'],
    [7_200, '2 h'],
    [432_000, '5 j'],
  ];
  for (const [seconds, expected] of cases) {
    expect(plain(formatDuration(seconds))).toBe(expected);
  }
});

test("la fin d'une période est exclue, dans le fuseau du dashboard", () => {
  const range = (from: string, to: string) =>
    formatRange(from, to, 'day', 'Europe/Paris').replace(/\s/g, ' ');
  // Minuit à Paris est à 23 h UTC la veille, en hiver
  expect(range('2026-12-22T23:00:00Z', '2026-12-23T23:00:00Z')).toBe('Le 23 déc. 2026');
  expect(range('2026-11-23T23:00:00Z', '2026-12-23T23:00:00Z')).toBe(
    'Du 24 nov. au 23 déc. 2026',
  );
  expect(range('2026-12-23T23:00:00Z', '2027-01-04T23:00:00Z')).toBe(
    'Du 24 déc. 2026 au 4 janv. 2027',
  );
  expect(
    formatRange('2026-12-23T17:55:00Z', '2026-12-23T18:55:00Z', 'minute', 'Europe/Paris'),
  ).toBe('De 18:55 à 19:54');
});

test("situe un point du graphique selon sa finesse, sans changer d'heure", () => {
  expect(formatTick('2026-12-23T14:05', 'minute', false)).toBe('14:05');
  expect(formatTick('2026-12-23T00:00', 'hour', true)).toBe('23 déc.');
  expect(plain(formatTick('2026-12-23T00:00', 'hour', false))).toBe('00 h');
  expect(plain(formatPoint('2026-12-23T14:00', 'hour'))).toBe('mercredi 23 décembre, 14 h');
  expect(formatPoint('2026-12-21T00:00', 'week')).toBe('semaine du 21 décembre');
});

test('traduit les causes de rejet, et garde telles quelles les inconnues', () => {
  expect(rejectReason('Invalid Address')).toBe("L'adresse n'existe pas");
  expect(rejectReason('Nouvelle cause')).toBe('Nouvelle cause');
  expect(rejectReason(null)).toBe('Cause non précisée par SendGrid');
});
