import { Delta } from '@/components/delta';
import { EventCell } from '@/components/event-cell';
import { Link } from '@/components/link';
import { untrackedOf } from '@/components/rates';
import { formatCount, formatDuration, formatShare } from '@/lib/format';
import { formatDateTime } from '@/lib/format-date';
import { type Period, withQuery } from '@/lib/period';
import type { EventStats } from '@/lib/types';

interface Props {
  event: EventStats;
  period: Period;
  timezone: string;
  withApp?: boolean;
  /** Les colonnes qui ont quelque chose à dire. */
  show: { tracking: boolean; opens: boolean; refusals: boolean };
}

export function EventRow({ event: e, period, timezone, withApp, show }: Props) {
  const { tracking, opens, refusals } = show;
  const email = e.channel === 'email';
  const inbox = e.channel === 'inbox';
  const tracked = e.sent - untrackedOf(e);
  return (
    <tr>
      <EventCell channel={e.channel} app={withApp ? e.app : undefined}>
        <Link
          href={withQuery(`/apps/${e.app}/log`, {
            ...period,
            event: e.event,
            channel: e.channel,
          })}
        >
          {e.event}
        </Link>
      </EventCell>
      <td className="num">{formatCount(e.sent)}</td>
      <td className="num">
        <Delta now={e.sent} before={e.previousSent} />
      </td>
      <td className="num">{formatShare(e.sent, e.sent + e.failed)}</td>
      <td className="num" data-alert={e.failed > 0 || undefined}>
        {formatCount(e.failed)}
      </td>
      <td className="num">{e.channel === 'push' ? formatCount(e.skipped) : '–'}</td>
      {refusals && <td className="num">{formatCount(e.refused)}</td>}
      <td className="num">{formatDuration(e.median)}</td>
      {tracking && (
        <td className="num">
          {email ? formatShare(e.delivered, e.delivered + e.rejected) : '–'}
        </td>
      )}
      {opens && (
        <td className="num">
          {email || inbox ? formatShare(inbox ? e.read : e.opened, tracked) : '–'}
        </td>
      )}
      {opens && (
        <td className="num">{email ? formatShare(e.clicked, tracked) : '–'}</td>
      )}
      {tracking && <td className="num">{email ? formatCount(e.rejected) : '–'}</td>}
      <td className="nowrap">{formatDateTime(e.last, timezone)}</td>
    </tr>
  );
}
