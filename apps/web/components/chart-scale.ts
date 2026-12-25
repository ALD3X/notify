import type { Bucket, Point } from '@/lib/types';

export type Series = 'email' | 'push' | 'failed';

export const seriesName: Record<Series, string> = {
  email: 'Email',
  push: 'Push',
  failed: 'Échecs',
};

/** Plus petit maximum d'axe « rond » dont la moitié est aussi un entier. */
export function axisMax(value: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  const steps = [1, 2, 3, 4, 5, 6, 8, 10].map((s) => s * unit);
  return steps.find((max) => max >= value && max % 2 === 0) ?? 10 * unit;
}

/** Les points datés sous l'axe : des heures rondes, ou des jours en partant du dernier. */
export function hasTick(points: Point[], i: number, bucket: Bucket) {
  const { at } = points[i];
  if (bucket === 'minute') return Number(at.slice(14)) % 15 === 0;
  if (bucket === 'hour') return Number(at.slice(11, 13)) % (points.length > 24 ? 12 : 4) === 0;
  const step = points.length > 60 ? 15 : points.length > 31 ? 9 : points.length > 10 ? 7 : 2;
  return (points.length - 1 - i) % step === 0;
}
