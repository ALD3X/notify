import { hasTick } from '@/components/chart-scale';
import { formatTick } from '@/lib/format-date';
import type { Bucket, Point } from '@/lib/types';

/** Les dates sous l'axe. */
export function ChartDates({ points, bucket }: { points: Point[]; bucket: Bucket }) {
  const last = points.length - 1;
  return (
    <div className="dates" aria-hidden>
      {points.map(
        (p, i) =>
          hasTick(points, i, bucket) && (
            <span
              key={p.at}
              data-edge={i === last ? 'end' : i === 0 ? 'start' : undefined}
              style={{ left: `${((i + 0.5) / points.length) * 100}%` }}
            >
              {formatTick(p.at, bucket, points.length > 24)}
            </span>
          ),
      )}
    </div>
  );
}
