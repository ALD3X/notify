import { AlertActions } from '@/components/alert-actions';
import { Link } from '@/components/link';
import { endOf, levelOf, SERVICE } from '@/lib/alerts';
import { formatCount, formatDuration, keepQuotes } from '@/lib/format';
import { formatDateTime } from '@/lib/format-date';
import type { Alert } from '@/lib/types';

/** Depuis quand, combien de fois, et où ça en est. */
export function AlertStatus({ alert, timezone }: { alert: Alert; timezone: string }) {
  const { openedAt, resolvedAt, acknowledgedAt, acknowledgedBy, count } = alert;
  const end = resolvedAt ? new Date(resolvedAt).getTime() : Date.now();
  const lasted = formatDuration((end - new Date(openedAt).getTime()) / 1_000);
  const facts = [
    resolvedAt ? `a duré ${lasted}` : `depuis ${lasted}`,
    count > 1 && `signalée ${formatCount(count)} fois`,
    resolvedAt
      ? `${endOf(alert).toLowerCase()} le ${formatDateTime(resolvedAt, timezone)}`
      : acknowledgedAt && `prise en charge par ${acknowledgedBy}`,
  ];
  return (
    <>
      <strong>{alert.app ?? SERVICE}</strong>, {facts.filter(Boolean).join(', ')}
    </>
  );
}

interface Props {
  alerts: Alert[];
  timezone: string;
}

export function AlertList({ alerts, timezone }: Props) {
  return (
    <ul className="alerts">
      {alerts.map((alert) => {
        const level = levelOf(alert.level);
        return (
          <li key={alert.id}>
            <span className={alert.resolvedAt ? 'badge' : level.badge}>{level.name}</span>
            <div>
              <h3>
                <Link href={`/alerts/${alert.id}`}>{keepQuotes(alert.title)}</Link>
              </h3>
              <p className="facts-line">
                <AlertStatus alert={alert} timezone={timezone} />
              </p>
              {alert.detail && <p className="detail">{keepQuotes(alert.detail)}</p>}
            </div>
            <AlertActions alert={alert} quiet />
          </li>
        );
      })}
    </ul>
  );
}
