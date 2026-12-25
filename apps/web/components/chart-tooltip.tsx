import { seriesName } from '@/components/chart-scale';
import { formatCount } from '@/lib/format';
import { formatPoint } from '@/lib/format-date';
import type { Bucket, Point } from '@/lib/types';

interface Props {
  point: Point;
  bucket: Bucket;
  /** Sa place dans la largeur, en pour cent. */
  position: number;
}

export function ChartTooltip({ point, bucket, position }: Props) {
  return (
    <div
      className="tooltip"
      style={{ left: `${position}%`, translate: `-${position}% 0` }}
    >
      <p>{formatPoint(point.at, bucket)}</p>
      <dl>
        {(['email', 'push', 'failed'] as const).map((key) => (
          <div key={key}>
            <dt className={`key-${key}`}>{seriesName[key]}</dt>
            <dd>{formatCount(point[key])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
