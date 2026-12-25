import { formatDecimal } from '@/lib/format';

interface DeltaProps {
  now: number | null;
  before: number | null;
  /** 'points' compare deux pourcentages : 97 % puis 98 % donnent +1 pt. */
  unit?: 'percent' | 'points';
  /** Sens d'une bonne nouvelle. Sans lui, l'évolution reste neutre. */
  better?: 'up' | 'down';
}

/** L'évolution depuis la période précédente. Rien s'il n'y a pas de quoi comparer. */
export function Delta({ now, before, unit = 'percent', better }: DeltaProps) {
  if (now === null || before === null || (unit === 'percent' && !before)) return null;
  const change = unit === 'points' ? (now - before) * 100 : (now / before - 1) * 100;
  const rounded = Math.abs(change) >= 10 ? Math.round(change) : Math.round(change * 10) / 10;
  const good = rounded > 0 === (better === 'up');
  const tone = !better || rounded === 0 ? undefined : good ? 'good' : 'bad';
  return (
    <span className="delta" data-tone={tone}>
      {rounded > 0 ? '+' : rounded < 0 ? '−' : '='}
      {rounded !== 0 && formatDecimal(Math.abs(rounded))}
      {rounded !== 0 && (unit === 'points' ? '\u00a0pt' : '\u00a0%')}
    </span>
  );
}
