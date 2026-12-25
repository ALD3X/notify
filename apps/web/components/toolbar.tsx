import type { ReactNode } from 'react';
import { formatClock, formatRange } from '@/lib/format-date';
import { type Params, type Period, refreshDelay } from '@/lib/period';
import type { Bucket } from '@/lib/types';
import { AutoRefresh } from '@/components/auto-refresh';
import { PeriodPicker } from '@/components/period-picker';

interface Props {
  path: string;
  period: Period;
  keep?: Params;
  /** Absent quand la période demandée est refusée. */
  range?: { from: string; to: string; bucket: Bucket; timezone: string };
  note?: ReactNode;
  /** Quand les chiffres ont été lus, si ce n'est pas maintenant. */
  at?: string;
  /** Met la page à jour toute seule si la période est en cours. */
  refresh?: boolean;
}

/** Au-dessus des chiffres : la période affichée, son choix et la mise à jour. */
export function Toolbar({ path, period, keep, range, note, at, refresh = true }: Props) {
  const seconds = refresh && range ? refreshDelay(period, range.to) : null;
  const now = new Date().toISOString();
  return (
    <div className="toolbar">
      <PeriodPicker path={path} period={period} keep={keep} />
      <p>
        {range && formatRange(range.from, range.to, range.bucket, range.timezone)}
        {note && <small>{note}</small>}
      </p>
      {range && seconds && (
        <AutoRefresh
          seconds={seconds}
          readAt={now}
          clock={formatClock(at ?? now, range.timezone)}
        />
      )}
    </div>
  );
}
