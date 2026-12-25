import { Delta } from '@/components/delta';
import { Tile } from '@/components/kpi-tile';
import { sentOf } from '@/components/rates';
import { formatCount, plural } from '@/lib/format';
import type { Stats } from '@/lib/types';

type Props = Pick<Stats, 'totals' | 'previous'>;

/** Le nombre de messages partis, et la part de chaque canal. */
export function SentTile({ totals, previous }: Props) {
  const sent = sentOf(totals);
  return (
    <Tile
      label="Messages envoyés"
      value={formatCount(sent)}
      delta={<Delta now={sent} before={sentOf(previous)} />}
      lead
    >
      {sent > 0 && (
        <span className="share" aria-hidden>
          <i className="key-email" style={{ flexGrow: totals!.email }} />
          <i className="key-push" style={{ flexGrow: totals!.push }} />
        </span>
      )}
      <span className="legend">
        <span className="key-email">{plural(totals?.email ?? 0, 'email', 'emails')}</span>
        <span className="key-push">{formatCount(totals?.push ?? 0)} push</span>
      </span>
    </Tile>
  );
}
