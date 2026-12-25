import { formatCount, formatShare } from '@/lib/format';

interface Props {
  items: { label: string; value: number }[];
  /** Ce qui vaut 100 %. */
  whole: number;
  color: 'email' | 'push' | 'inbox' | 'neutral';
}

/** Des quantités comparées à un même total, avec leur part. */
export function BarList({ items, whole, color }: Props) {
  return (
    <dl className={`bars key-${color}`}>
      {items.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <span>
              {formatCount(value)} <small>{formatShare(value, whole)}</small>
            </span>
            <i
              style={{
                width: `${whole ? Math.min(100, (value / whole) * 100) : 0}%`,
                minWidth: value ? 2 : 0,
              }}
            />
          </dd>
        </div>
      ))}
    </dl>
  );
}
